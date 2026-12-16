import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import {
  applyMutationToQueue,
  canReassignOrderNumber,
  createSyncDrainRunner,
  processQueueItems,
  reassignQueuedOrderId,
} from '../services/syncQueueLogic.mjs';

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
    await srv.loginAs('admin');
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
    await srv.loginAs('admin');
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
    await srv.loginAs('admin');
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

test('D1-R2-2: 3 rapid sales against a 1.2s slow server all drain automatically without stalling, and down server stops for backoff', async () => {
  const store = makeMemoryStore([]);
  const delivered = [];
  let transientCalls = 0;

  const runner = createSyncDrainRunner({
    isOnline: () => true,
    runPass: () =>
      processQueueItems(
        store.all(),
        async it => {
          await new Promise(r => setTimeout(r, 1200));
          delivered.push(it.data.id);
        },
        store
      ),
    onTransientFailure: () => {
      transientCalls += 1;
    },
  });

  // Queue 3 sales 50ms apart while the first 1.2s pass is still running
  await store.save({ id: 'sq-s1', recordKey: 'orders:s1', entity: 'orders', operation: 'create', data: { id: 's1' }, timestamp: 1, retries: 0, status: 'pending' });
  const drainPromise = runner.trigger();
  await new Promise(r => setTimeout(r, 50));
  await store.save({ id: 'sq-s2', recordKey: 'orders:s2', entity: 'orders', operation: 'create', data: { id: 's2' }, timestamp: 2, retries: 0, status: 'pending' });
  void runner.trigger();
  await new Promise(r => setTimeout(r, 50));
  await store.save({ id: 'sq-s3', recordKey: 'orders:s3', entity: 'orders', operation: 'create', data: { id: 's3' }, timestamp: 3, retries: 0, status: 'pending' });
  void runner.trigger();

  await drainPromise;
  assert.deepEqual(delivered, ['s1', 's2', 's3']);
  assert.equal(store.all().length, 0);
  assert.equal(transientCalls, 0);

  // Down server must NOT spin forever; it should stop after 1 pass and invoke onTransientFailure
  const downStore = makeMemoryStore([
    { id: 'sq-down', recordKey: 'orders:d1', entity: 'orders', operation: 'create', data: { id: 'd1' }, timestamp: 1, retries: 0, status: 'pending' },
  ]);
  let passCount = 0;
  let backoffCount = 0;
  const downRunner = createSyncDrainRunner({
    isOnline: () => true,
    runPass: () => {
      passCount += 1;
      return processQueueItems(
        downStore.all(),
        async () => {
          const err = new Error('ECONNREFUSED');
          err.isNetworkError = true;
          throw err;
        },
        downStore
      );
    },
    onTransientFailure: () => {
      backoffCount += 1;
    },
  });
  await downRunner.trigger();
  assert.equal(passCount, 1);
  assert.equal(backoffCount, 1);
  assert.equal(downStore.get('sq-down')?.retries, 1);
});

test('D1-R2-3a: deleting an item while another item is syncing prevents execution and never re-saves deleted items', async () => {
  const store = makeMemoryStore([
    { id: 'sq-a', recordKey: 'orders:A', entity: 'orders', operation: 'create', data: { id: 'A' }, timestamp: 1, retries: 0, status: 'pending' },
    { id: 'sq-b', recordKey: 'orders:B', entity: 'orders', operation: 'create', data: { id: 'B' }, timestamp: 2, retries: 0, status: 'pending' },
  ]);
  const executed = [];
  await processQueueItems(
    store.all(),
    async it => {
      executed.push(it.id);
      if (it.id === 'sq-a') {
        // Concurrently delete B while A is in-flight
        await store.remove('sq-b');
      }
    },
    store
  );
  assert.deepEqual(executed, ['sq-a']);
  assert.equal(store.all().length, 0);

  // Also: if A fails transiently AFTER being removed concurrently, A must NOT be re-saved
  const store2 = makeMemoryStore([
    { id: 'sq-a2', recordKey: 'orders:A2', entity: 'orders', operation: 'create', data: { id: 'A2' }, timestamp: 1, retries: 0, status: 'pending' },
  ]);
  await processQueueItems(
    store2.all(),
    async () => {
      await store2.remove('sq-a2');
      const err = new Error('Network');
      err.isNetworkError = true;
      throw err;
    },
    store2
  );
  assert.equal(store2.all().length, 0);
});

test('D1-R2-3b: deleting an order whose create had retries > 0 enqueues a delete for the server', async () => {
  const orderId = crypto.randomUUID();
  const store = makeMemoryStore([
    {
      id: 'sq-lost-resp',
      recordKey: `orders:${orderId}`,
      entity: 'orders',
      operation: 'create',
      data: { id: orderId, orderNumber: '01-000050' },
      timestamp: 1,
      retries: 1,
      status: 'pending',
    },
  ]);

  const res = await applyMutationToQueue(
    store.all(),
    { entity: 'orders', operation: 'delete', data: { id: orderId } },
    store,
    new Set()
  );

  assert.equal(res.action, 'enqueued');
  const remaining = store.all();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].operation, 'delete');
  assert.equal(remaining[0].data.id, orderId);
});

test('D1-R2-4: only ORDER_NUMBER_CONFLICT allows reassigning, and reassignQueuedOrderId updates queued updates/treasury to new id', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    assert.equal(
      canReassignOrderNumber({
        entity: 'orders',
        operation: 'create',
        status: 'needs_review',
        lastStatus: 409,
        lastCode: 'ORDER_CONFLICT',
      }),
      false
    );
    assert.equal(
      canReassignOrderNumber({
        entity: 'orders',
        operation: 'create',
        status: 'needs_review',
        lastStatus: 409,
        lastCode: 'ORDER_NUMBER_CONFLICT',
      }),
      true
    );

    const oldId = crypto.randomUUID();
    const newId = crypto.randomUUID();
    const store = makeMemoryStore([
      {
        id: 'sq-o-create',
        recordKey: `orders:${oldId}`,
        entity: 'orders',
        operation: 'create',
        data: {
          id: oldId,
          orderNumber: '01-000001',
          items: [],
          subtotal: 30,
          discount: 0,
          tax: 0,
          serviceCharge: 0,
          total: 30,
          paymentMethod: 'cash',
          type: 'takeaway',
          status: 'completed',
          customerName: 'Before',
          createdAt: new Date().toISOString(),
        },
        timestamp: 1,
        retries: 0,
        status: 'needs_review',
        lastStatus: 409,
        lastCode: 'ORDER_NUMBER_CONFLICT',
      },
      {
        id: 'sq-o-update',
        recordKey: `orders:${oldId}`,
        entity: 'orders',
        operation: 'update',
        data: { id: oldId, customerName: 'After' },
        timestamp: 2,
        retries: 0,
        status: 'pending',
      },
      {
        id: 'sq-t-create',
        recordKey: 'treasury:t1',
        entity: 'treasury',
        operation: 'create',
        data: { id: 't1', type: 'income', category: 'sales', amount: 30, date: new Date().toISOString(), description: 'Order #01-000001', referenceId: oldId },
        timestamp: 3,
        retries: 0,
        status: 'pending',
      },
    ]);

    const res = await reassignQueuedOrderId(store.all(), 'sq-o-create', newId, '01-000099', store);
    assert.equal(res.oldOrderId, oldId);

    // Flush to real server: create + update + treasury should all succeed on newId
    await processQueueItems(
      store.all(),
      async it => {
        const r = it.entity === 'orders'
          ? (it.operation === 'create'
            ? await srv.request('/api/orders', { method: 'POST', body: it.data })
            : await srv.request(`/api/orders/${it.data.id}`, { method: 'PUT', body: it.data }))
          : await srv.request('/api/treasury', { method: 'POST', body: it.data });
        if (!r.ok) {
          const err = new Error(r.text);
          err.status = r.status;
          throw err;
        }
      },
      store
    );

    assert.equal(store.all().length, 0);
    const ordersList = await srv.request('/api/orders');
    const saved = ordersList.json.find(o => o.id === newId);
    assert.ok(saved);
    assert.equal(saved.orderNumber, '01-000099');
    assert.equal(saved.customerName, 'After');
  } finally {
    await srv.stop();
  }
});

test('D1-R3-1: createSyncDrainRunner schedules retry when one item succeeds and another gets 503 in the same pass', async () => {
  const store = makeMemoryStore([
    { id: 'sq-ok', recordKey: 'orders:ok', entity: 'orders', operation: 'create', data: { id: 'ok' }, timestamp: 1, retries: 0, status: 'pending' },
    { id: 'sq-503', recordKey: 'orders:503', entity: 'orders', operation: 'create', data: { id: '503' }, timestamp: 2, retries: 0, status: 'pending' },
  ]);
  let transientCalls = 0;

  const runner = createSyncDrainRunner({
    isOnline: () => true,
    runPass: () =>
      processQueueItems(
        store.all(),
        async it => {
          if (it.id === 'sq-503') {
            const err = new Error('Service Unavailable');
            err.status = 503;
            throw err;
          }
        },
        store
      ),
    onTransientFailure: () => {
      transientCalls += 1;
    },
  });

  await runner.trigger();
  assert.equal(store.all().length, 1);
  assert.equal(transientCalls, 1, 'onTransientFailure must fire whenever any transient failure remains');
});

test('H10: 401 pauses sync queue without marking needs_review or triggering transient retries', async () => {
  const store = makeMemoryStore([
    { id: 'sq-auth-1', recordKey: 'sales:1', entity: 'sales', operation: 'create', data: { id: '1' }, timestamp: 1, retries: 0, status: 'pending' },
    { id: 'sq-auth-2', recordKey: 'sales:2', entity: 'sales', operation: 'create', data: { id: '2' }, timestamp: 2, retries: 0, status: 'pending' },
  ]);

  let attempts = 0;
  let transientCalls = 0;
  const runner = createSyncDrainRunner({
    isOnline: () => true,
    runPass: () =>
      processQueueItems(
        store.all(),
        async () => {
          attempts += 1;
          const err = new Error('Unauthorized');
          err.status = 401;
          throw err;
        },
        store
      ),
    onTransientFailure: () => {
      transientCalls += 1;
    },
  });

  await runner.trigger();
  assert.equal(attempts, 1, 'queue must stop immediately on first 401');
  assert.equal(transientCalls, 0, '401 must not schedule transient backoff retries');
  assert.equal(store.all().length, 2);
  assert.equal(store.all()[0].status, 'pending');
  assert.equal(store.all()[1].status, 'pending');
});
