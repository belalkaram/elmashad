import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer } from './helpers/server.mjs';
import { computeNextDeviceSequence } from '../services/deviceSequence.mjs';

function makeSale(id, orderNumber, shiftId, createdAt = new Date().toISOString(), qty = 1) {
  return {
    id,
    orderNumber,
    createdAt,
    source: 'pos',
    lines: [{ menuItemId: 'menu-001', quantity: qty, unitPriceShown: 25 }],
    payment: { method: 'cash', received: 25 * qty },
    orderType: 'takeaway',
    shiftId,
  };
}

test('D1-1: /api/devices/register assigns unique device codes and tracks lastSequence', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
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
    await srv.loginAs('admin');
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

    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-d1-g1', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);

    for (let i = 0; i < timestamps.length; i++) {
      const num = `${code}-${String(i + 1).padStart(6, '0')}`;
      const res = await srv.request('/api/sales', {
        method: 'POST',
        body: makeSale(crypto.randomUUID(), num, 'sh-d1-g1', timestamps[i], 1),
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
    await srv.loginAs('admin');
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

    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-d1-g2', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);

    const tasks = [];
    for (let i = 1; i <= 10; i++) {
      tasks.push(
        srv.request('/api/sales', {
          method: 'POST',
          body: makeSale(crypto.randomUUID(), `${d1.json.code}-${String(i).padStart(6, '0')}`, 'sh-d1-g2'),
        }),
        srv.request('/api/sales', {
          method: 'POST',
          body: makeSale(crypto.randomUUID(), `${d2.json.code}-${String(i).padStart(6, '0')}`, 'sh-d1-g2'),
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
    await srv.loginAs('admin');
    const before = await srv.request('/api/orders');
    const beforeCount = before.json.length;

    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-d1-idemp', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);

    const order = makeSale(crypto.randomUUID(), '01-000001', 'sh-d1-idemp', '2026-12-15T10:00:00.000Z', 2);
    const first = await srv.request('/api/sales', { method: 'POST', body: order });
    assert.equal(first.status, 200);

    // Same id, identical content -> 200 idempotent
    const sameRetry = await srv.request('/api/sales', { method: 'POST', body: order });
    assert.equal(sameRetry.status, 200);

    // Same id, different content -> 409
    const diffContent = await srv.request('/api/sales', {
      method: 'POST',
      body: { ...order, lines: [{ menuItemId: 'menu-001', quantity: 5, unitPriceShown: 25 }] },
    });
    assert.equal(diffContent.status, 409);

    // Different id, duplicate orderNumber -> 409
    const dupNumber = await srv.request('/api/sales', {
      method: 'POST',
      body: makeSale(crypto.randomUUID(), '01-000001', 'sh-d1-idemp'),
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
    await srv.loginAs('admin');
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

test('D1-R1-2: POST /api/orders idempotency ignores object key order in items', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-d1-keys', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);
    const id = crypto.randomUUID();
    const firstPayload = {
      id,
      orderNumber: '01-000101',
      source: 'pos',
      lines: [
        {
          menuItemId: 'menu-001',
          variantId: 'v1',
          quantity: 2,
          unitPriceShown: 25,
          selectedVariant: { id: 'v1', nameAr: 'صغير', price: 25 },
        },
      ],
      payment: { method: 'cash', received: 50 },
      orderType: 'takeaway',
      shiftId: 'sh-d1-keys',
      createdAt: '2026-12-15T10:00:00.000Z',
    };

    const res1 = await srv.request('/api/sales', { method: 'POST', body: firstPayload });
    assert.equal(res1.status, 200);

    // Same content, different key order inside lines & nested objects (as PostgreSQL JSONB returns)
    const reorderedPayload = {
      ...firstPayload,
      lines: [
        {
          selectedVariant: { price: 25, nameAr: 'صغير', id: 'v1' },
          unitPriceShown: 25,
          quantity: 2,
          variantId: 'v1',
          menuItemId: 'menu-001',
        },
      ],
    };

    const res2 = await srv.request('/api/sales', { method: 'POST', body: reorderedPayload });
    assert.equal(res2.status, 200, 'reordered keys with identical values must return 200, not 409');
  } finally {
    await srv.stop();
  }
});

test('D1-R1-5: server boots cleanly on pre-D1 D0 database without DB init failed', async () => {
  const seedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-d0-seed-'));
  const seedDbPath = path.join(seedDir, 'd0.db');
  const db = new DatabaseSync(seedDbPath);
  db.exec(`
    CREATE TABLE categories (id VARCHAR(100) PRIMARY KEY, name_ar VARCHAR(255) NOT NULL, name_en VARCHAR(255) NOT NULL, icon VARCHAR(50), updated_at TEXT);
    INSERT INTO categories (id, name_ar, name_en, icon) VALUES ('cat-1', 'قهوة', 'Coffee', 'coffee');
    CREATE TABLE orders (
      id VARCHAR(100) PRIMARY KEY,
      items TEXT DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      service_charge REAL DEFAULT 0,
      total REAL DEFAULT 0,
      payment_method VARCHAR(30),
      amount_received REAL,
      change_amount REAL,
      customer_id VARCHAR(100),
      customer_name VARCHAR(255),
      type VARCHAR(30),
      status VARCHAR(30) DEFAULT 'pending',
      created_at TEXT,
      completed_at TEXT,
      shift_id VARCHAR(100),
      performed_by TEXT,
      table_id VARCHAR(100),
      table_name VARCHAR(100),
      updated_at TEXT
    );
    INSERT INTO orders (id, items, subtotal, total, payment_method, type, status, created_at)
    VALUES ('501', '[]', 40, 40, 'cash', 'takeaway', 'completed', '2026-12-01T10:00:00.000Z');
  `);
  db.close();

  let srv;
  try {
    srv = await startTestServer({ seedDbPath });
    await srv.loginAs('admin');
    const logs = srv.getLogs();
    assert.equal(logs.stderr.includes('DB init failed'), false, `Unexpected DB init error: ${logs.stderr}`);
    const ordersRes = await srv.request('/api/orders');
    assert.equal(ordersRes.status, 200);
    assert.equal(ordersRes.json.length, 1);
    assert.equal(ordersRes.json[0].orderNumber, '501');
  } finally {
    if (srv) await srv.stop();
    fs.rmSync(seedDir, { recursive: true, force: true });
  }
});

test('D1-R1-6: computeNextDeviceSequence takes max of post-await local sequence, server sequence, and queued orders', () => {
  assert.equal(
    computeNextDeviceSequence(5, 2, '01', ['01-000007', '02-000099']),
    7
  );
  assert.equal(
    computeNextDeviceSequence(8, 3, '01', ['01-000004']),
    8
  );
});
