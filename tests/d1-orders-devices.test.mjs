import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer } from './helpers/server.mjs';

function makeOrder(id, orderNumber, total, createdAt = new Date().toISOString()) {
  return {
    id,
    orderNumber,
    items: [{ id: 'menu-001', name: 'Tea', price: total, quantity: 1 }],
    subtotal: total,
    discount: 0,
    tax: 0,
    serviceCharge: 0,
    total,
    paymentMethod: 'cash',
    type: 'takeaway',
    status: 'completed',
    createdAt,
  };
}

test('D1-1: /api/devices/register assigns unique device codes and tracks lastSequence', async () => {
  const srv = await startTestServer();
  try {
    const key1 = crypto.randomUUID();
    const key2 = crypto.randomUUID();

    const r1 = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: key1, label: 'Cashier 1' },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json?.code, '01');
    assert.equal(r1.json?.lastSequence, 0);

    const r1Again = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: key1, label: 'Cashier 1' },
    });
    assert.equal(r1Again.status, 200);
    assert.equal(r1Again.json?.code, '01');

    const r2 = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: key2, label: 'Cashier 2' },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json?.code, '02');
  } finally {
    await srv.stop();
  }
});

test('D1 Exit Gate 1: two consecutive days with 3 orders each produce 6 unique orders', async () => {
  const srv = await startTestServer();
  try {
    const dev = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'POS-1' },
    });
    assert.equal(dev.status, 200);
    const code = dev.json.code;

    const before = await srv.request('/api/orders');
    const beforeCount = before.json.length;

    const day1 = ['2026-12-14T10:00:00.000Z', '2026-12-14T14:00:00.000Z', '2026-12-14T22:00:00.000Z'];
    const day2 = ['2026-12-15T09:00:00.000Z', '2026-12-15T13:00:00.000Z', '2026-12-15T20:00:00.000Z'];
    const timestamps = [...day1, ...day2];

    for (let i = 0; i < timestamps.length; i++) {
      const num = `${code}-${String(i + 1).padStart(6, '0')}`;
      const res = await srv.request('/api/orders', {
        method: 'POST',
        body: makeOrder(crypto.randomUUID(), num, 25 + i, timestamps[i]),
      });
      assert.equal(res.status, 200);
    }

    const list = await srv.request('/api/orders');
    assert.equal(list.status, 200);
    assert.equal(list.json.length, beforeCount + 6);
    const uniqueNums = new Set(list.json.map(o => o.orderNumber));
    assert.equal(uniqueNums.size, beforeCount + 6);
  } finally {
    await srv.stop();
  }
});

test('D1 Exit Gate 2: two concurrent devices selling 10 orders each produce 20 unique orders and numbers', async () => {
  const srv = await startTestServer();
  try {
    const d1 = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'Dev 1' },
    });
    const d2 = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'Dev 2' },
    });
    assert.equal(d1.status, 200);
    assert.equal(d2.status, 200);

    const before = await srv.request('/api/orders');
    const beforeCount = before.json.length;

    const tasks = [];
    for (let i = 1; i <= 10; i++) {
      tasks.push(
        srv.request('/api/orders', {
          method: 'POST',
          body: makeOrder(crypto.randomUUID(), `${d1.json.code}-${String(i).padStart(6, '0')}`, 10 + i),
        }),
        srv.request('/api/orders', {
          method: 'POST',
          body: makeOrder(crypto.randomUUID(), `${d2.json.code}-${String(i).padStart(6, '0')}`, 20 + i),
        })
      );
    }

    const results = await Promise.all(tasks);
    for (const r of results) {
      assert.equal(r.status, 200);
    }

    const list = await srv.request('/api/orders');
    assert.equal(list.status, 200);
    assert.equal(list.json.length, beforeCount + 20);
    const uniqueIds = new Set(list.json.map(o => o.id));
    const uniqueNums = new Set(list.json.map(o => o.orderNumber));
    assert.equal(uniqueIds.size, beforeCount + 20);
    assert.equal(uniqueNums.size, beforeCount + 20);
  } finally {
    await srv.stop();
  }
});

test('D1-1: POST /api/orders is idempotent on identical retry and returns 409 on conflict', async () => {
  const srv = await startTestServer();
  try {
    const before = await srv.request('/api/orders');
    const beforeCount = before.json.length;

    const order = makeOrder(crypto.randomUUID(), '01-000001', 50, '2026-12-15T10:00:00.000Z');
    const first = await srv.request('/api/orders', { method: 'POST', body: order });
    assert.equal(first.status, 200);

    // Same id, identical content -> 200 idempotent
    const sameRetry = await srv.request('/api/orders', { method: 'POST', body: order });
    assert.equal(sameRetry.status, 200);

    // Same id, different content -> 409
    const diffContent = await srv.request('/api/orders', {
      method: 'POST',
      body: { ...order, total: 999 },
    });
    assert.equal(diffContent.status, 409);

    // Different id, duplicate orderNumber -> 409
    const dupNumber = await srv.request('/api/orders', {
      method: 'POST',
      body: makeOrder(crypto.randomUUID(), '01-000001', 60),
    });
    assert.equal(dupNumber.status, 409);

    const list = await srv.request('/api/orders');
    assert.equal(list.json.length, beforeCount + 1);
    assert.equal(list.json.find(o => o.id === order.id)?.total, 50);
  } finally {
    await srv.stop();
  }
});

test('D1-1: legacy orders keep their id as orderNumber and totals without loss; daily counter is removed', async () => {
  const srv = await startTestServer();
  try {
    const before = await srv.request('/api/orders');
    assert.equal(before.status, 200);
    const beforeCount = before.json.length;
    const beforeSum = before.json.reduce((s, o) => s + o.total, 0);

    const db = new DatabaseSync(srv.dbPath);
    db.prepare(
      `INSERT INTO orders (id, items, subtotal, discount, tax, service_charge, total, payment_method, type, status, created_at)
       VALUES (?, ?, ?, 0, 0, 0, ?, 'cash', 'takeaway', 'completed', ?)`
    ).run('1001', '[]', 120, 120, '2026-12-01T10:00:00.000Z');
    db.prepare(
      `INSERT INTO orders (id, items, subtotal, discount, tax, service_charge, total, payment_method, type, status, created_at)
       VALUES (?, ?, ?, 0, 0, 0, ?, 'cash', 'takeaway', 'completed', ?)`
    ).run('1002', '[]', 80, 80, '2026-12-02T10:00:00.000Z');
    db.close();

    const list = await srv.request('/api/orders');
    assert.equal(list.status, 200);
    assert.equal(list.json.length, beforeCount + 2);
    const totalSum = list.json.reduce((s, o) => s + o.total, 0);
    assert.equal(totalSum, beforeSum + 200);
    assert.equal(list.json.find(o => o.id === '1001')?.orderNumber, '1001');
    assert.equal(list.json.find(o => o.id === '1002')?.orderNumber, '1002');

    const oldCounter = await srv.request('/api/counters/next-order-number');
    assert.equal(oldCounter.status, 404);
  } finally {
    await srv.stop();
  }
});
