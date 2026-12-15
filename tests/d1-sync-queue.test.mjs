import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { applyMutationToQueue, processQueueItems } from '../services/syncQueueLogic.mjs';

function makeMemoryStore(initial = []) {
  const map = new Map(initial.map(item => [item.id, structuredClone(item)]));
  return {
    all: () => Array.from(map.values()),
    get: id => map.get(id),
    save: async item => { map.set(item.id, structuredClone(item)); },
    remove: async id => { map.delete(id); },
  };
}

test('D1-2: 4xx error moves item to needs_review without deleting it', async () => {
  const item = {
    id: 'q1',
    recordKey: 'orders:o1',
    entity: 'orders',
    operation: 'create',
    data: { id: 'o1' },
    timestamp: 100,
    retries: 0,
    status: 'pending',
  };
  const store = makeMemoryStore([item]);

  const result = await processQueueItems(
    store.all(),
    async () => {
      const err = new Error('Conflict');
      err.status = 409;
      err.isNetworkError = false;
      throw err;
    },
    store
  );

  assert.equal(result.needsReviewCount, 1);
  assert.equal(result.pendingCount, 0);
  const saved = store.get('q1');
  assert.ok(saved, '4xx item must not be deleted');
  assert.equal(saved.status, 'needs_review');
  assert.equal(saved.lastStatus, 409);
  assert.match(saved.lastError, /Conflict/);
});

test('D1-2: network/5xx errors retry beyond 5 attempts without dropping and succeed on recovery', async () => {
  const item = {
    id: 'q2',
    recordKey: 'orders:o2',
    entity: 'orders',
    operation: 'create',
    data: { id: 'o2' },
    timestamp: 100,
    retries: 0,
    status: 'pending',
  };
  const store = makeMemoryStore([item]);

  let attempts = 0;
  for (let i = 0; i < 7; i++) {
    await processQueueItems(
      store.all(),
      async () => {
        attempts += 1;
        const err = new Error('Server Unavailable');
        err.status = 503;
        err.isNetworkError = false;
        throw err;
      },
      store
    );
  }

  const after7 = store.get('q2');
  assert.ok(after7, 'item must never be dropped after >5 transient failures');
  assert.equal(after7.retries, 7);
  assert.equal(after7.status, 'pending');

  const recovered = await processQueueItems(store.all(), async () => {}, store);
  assert.equal(recovered.processed, 1);
  assert.equal(store.all().length, 0);
});

test('D1-2: failed item blocks subsequent items for the same recordKey but not other records', async () => {
  const store = makeMemoryStore([
    { id: 'a1', recordKey: 'orders:A', entity: 'orders', operation: 'create', data: { id: 'A' }, timestamp: 1, retries: 0, status: 'pending' },
    { id: 'a2', recordKey: 'orders:A', entity: 'orders', operation: 'update', data: { id: 'A' }, timestamp: 2, retries: 0, status: 'pending' },
    { id: 'b1', recordKey: 'orders:B', entity: 'orders', operation: 'create', data: { id: 'B' }, timestamp: 3, retries: 0, status: 'pending' },
  ]);

  const executed = [];
  await processQueueItems(
    store.all(),
    async it => {
      executed.push(it.id);
      if (it.id === 'a1') {
        const err = new Error('Bad data');
        err.status = 422;
        throw err;
      }
    },
    store
  );

  assert.deepEqual(executed, ['a1', 'b1']);
  assert.equal(store.get('a1')?.status, 'needs_review');
  assert.equal(store.get('a2')?.status, 'pending');
  assert.equal(store.get('b1'), undefined);
});

test('D1 Exit Gate 3: 5 offline orders flush cleanly to server with zero duplicates', async () => {
  const srv = await startTestServer();
  try {
    const before = await srv.request('/api/orders');
    const beforeCount = before.json.length;

    const dev = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'Offline POS' },
    });
    const code = dev.json.code;

    const queued = [];
    for (let i = 1; i <= 5; i++) {
      queued.push({
        id: `q-off-${i}`,
        recordKey: `orders:off-${i}`,
        entity: 'orders',
        operation: 'create',
        data: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-${String(i).padStart(6, '0')}`,
          items: [{ id: 'menu-001', name: 'Tea', price: 15, quantity: 1 }],
          subtotal: 15,
          discount: 0,
          tax: 0,
          serviceCharge: 0,
          total: 15,
          paymentMethod: 'cash',
          type: 'takeaway',
          status: 'completed',
          createdAt: new Date().toISOString(),
        },
        timestamp: i,
        retries: 0,
        status: 'pending',
      });
    }

    const store = makeMemoryStore(queued);
    // Simulate offline first: network failure
    await processQueueItems(
      store.all(),
      async () => {
        const err = new Error('Offline');
        err.isNetworkError = true;
        throw err;
      },
      store
    );
    assert.equal(store.all().length, 5);

    // Reconnect and flush to real server
    const flush = await processQueueItems(
      store.all(),
      async it => {
        const res = await srv.request('/api/orders', { method: 'POST', body: it.data });
        if (!res.ok) {
          const err = new Error(res.text);
          err.status = res.status;
          throw err;
        }
      },
      store
    );
    assert.equal(flush.processed, 5);
    assert.equal(store.all().length, 0);

    const serverOrders = await srv.request('/api/orders');
    assert.equal(serverOrders.json.length, beforeCount + 5);
  } finally {
    await srv.stop();
  }
});

test('D1-R1-3: deleting an unsent queued order cancels its pending create so it never resurrects', async () => {
  const srv = await startTestServer();
  try {
    const before = await srv.request('/api/orders');
    const beforeCount = before.json.length;

    const orderId = crypto.randomUUID();
    const store = makeMemoryStore([
      {
        id: 'sq-create-1',
        recordKey: `orders:${orderId}`,
        entity: 'orders',
        operation: 'create',
        data: {
          id: orderId,
          orderNumber: '01-000033',
          items: [],
          subtotal: 30,
          discount: 0,
          tax: 0,
          serviceCharge: 0,
          total: 30,
          paymentMethod: 'cash',
          type: 'takeaway',
          status: 'completed',
          createdAt: new Date().toISOString(),
        },
        timestamp: 1,
        retries: 0,
        status: 'pending',
      },
    ]);

    await applyMutationToQueue(
      store.all(),
      { entity: 'orders', operation: 'delete', data: { id: orderId } },
      store,
      new Set()
    );

    assert.equal(store.all().length, 0, 'unsent create must be cancelled when deleted locally');

    await processQueueItems(
      store.all(),
      async it => {
        await srv.request('/api/orders', { method: 'POST', body: it.data });
      },
      store
    );

    const after = await srv.request('/api/orders');
    assert.equal(after.json.length, beforeCount);
    assert.equal(after.json.some(o => o.id === orderId), false);
  } finally {
    await srv.stop();
  }
});

test('D1-R1-3: updating a queued order enqueues update behind create so update reaches server', async () => {
  const srv = await startTestServer();
  try {
    const orderId = crypto.randomUUID();
    const store = makeMemoryStore([
      {
        id: 'sq-create-2',
        recordKey: `orders:${orderId}`,
        entity: 'orders',
        operation: 'create',
        data: {
          id: orderId,
          orderNumber: '01-000034',
          items: [],
          subtotal: 40,
          discount: 0,
          tax: 0,
          serviceCharge: 0,
          total: 40,
          paymentMethod: 'cash',
          type: 'takeaway',
          status: 'completed',
          customerName: 'Initial',
          createdAt: new Date().toISOString(),
        },
        timestamp: 1,
        retries: 0,
        status: 'pending',
      },
    ]);

    await applyMutationToQueue(
      store.all(),
      { entity: 'orders', operation: 'update', data: { id: orderId, customerName: 'Updated' } },
      store,
      new Set()
    );

    assert.equal(store.all().length, 2);

    await processQueueItems(
      store.all(),
      async it => {
        const res = it.operation === 'create'
          ? await srv.request('/api/orders', { method: 'POST', body: it.data })
          : await srv.request(`/api/orders/${it.data.id}`, { method: 'PUT', body: it.data });
        if (!res.ok) {
          const err = new Error(res.text);
          err.status = res.status;
          throw err;
        }
      },
      store
    );

    assert.equal(store.all().length, 0);
    const list = await srv.request('/api/orders');
    assert.equal(list.json.find(o => o.id === orderId)?.customerName, 'Updated');
  } finally {
    await srv.stop();
  }
});
