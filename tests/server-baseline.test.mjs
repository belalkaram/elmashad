import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startTestServer } from './helpers/server.mjs';

test('startTestServer refuses to start when DATABASE_URL or NEON_DATABASE_URL is set', async () => {
  await assert.rejects(
    () => startTestServer({ env: { DATABASE_URL: 'postgres://localhost/fake' } }),
    /Refusing to start test server/
  );
  await assert.rejects(
    () => startTestServer({ env: { NEON_DATABASE_URL: 'postgresql://localhost/fake' } }),
    /Refusing to start test server/
  );

  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://localhost/from-process-env';
  try {
    await assert.rejects(
      () => startTestServer({ env: { CUSTOM_FLAG: '1' } }),
      /Refusing to start test server/
    );
  } finally {
    if (prevDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDbUrl;
    }
  }
});

test('startTestServer boots on temporary SQLite and cleans up on stop', async () => {
  const srv = await startTestServer();
  let cleanedUp = false;
  try {
    assert.ok(fs.existsSync(srv.dbPath), 'temp SQLite DB file should exist while running');
    const health = await srv.request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json?.ok, true);
  } finally {
    await srv.stop();
    cleanedUp = !fs.existsSync(srv.tempDir);
  }
  assert.equal(cleanedUp, true, 'temp directory should be deleted after stop()');
});

test('C1: posting a new order with an existing id must not overwrite the old order', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const first = await srv.request('/api/orders', {
      method: 'POST',
      body: {
        id: '1',
        items: [{ id: 'item-1', name: 'Tea', price: 10, quantity: 1 }],
        subtotal: 10,
        discount: 0,
        tax: 0,
        serviceCharge: 0,
        total: 10,
        paymentMethod: 'cash',
        type: 'takeaway',
        status: 'completed',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
    });
    assert.equal(first.status, 200);

    const second = await srv.request('/api/orders', {
      method: 'POST',
      body: {
        id: '1',
        items: [{ id: 'item-2', name: 'Coffee', price: 99, quantity: 1 }],
        subtotal: 99,
        discount: 0,
        tax: 0,
        serviceCharge: 0,
        total: 99,
        paymentMethod: 'cash',
        type: 'takeaway',
        status: 'completed',
        createdAt: '2026-01-02T10:00:00.000Z',
      },
    });
    assert.equal(second.status, 409, 'duplicate order id with different content must be rejected with 409');

    const list = await srv.request('/api/orders');
    assert.equal(list.status, 200);
    const saved = list.json.find(o => o.id === '1');
    assert.equal(saved.total, 10, 'original order total must remain intact');
  } finally {
    await srv.stop();
  }
});

test('B4: deleting an order must also remove or reverse its treasury transaction', { todo: 'B4 — fixed in D3' }, async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const orderRes = await srv.request('/api/orders', {
      method: 'POST',
      body: {
        id: 'ord-b4-1',
        items: [{ id: 'item-1', name: 'Tea', price: 50, quantity: 1 }],
        subtotal: 50,
        discount: 0,
        tax: 0,
        serviceCharge: 0,
        total: 50,
        paymentMethod: 'cash',
        type: 'takeaway',
        status: 'completed',
      },
    });
    assert.equal(orderRes.status, 200);

    const trRes = await srv.request('/api/treasury', {
      method: 'POST',
      body: {
        id: 'tr-b4-1',
        type: 'income',
        category: 'sales',
        amount: 50,
        date: '2026-01-01T10:00:00.000Z',
        description: 'Order ord-b4-1',
        referenceId: 'ord-b4-1',
      },
    });
    assert.equal(trRes.status, 200);

    const delRes = await srv.request('/api/orders/ord-b4-1', { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    const treasuryList = await srv.request('/api/treasury');
    assert.equal(treasuryList.status, 200);
    const leftover = treasuryList.json.filter(t => t.referenceId === 'ord-b4-1');
    assert.equal(leftover.length, 0, 'treasury transaction for deleted order must not remain');
  } finally {
    await srv.stop();
  }
});

test('B15a: server must reject negative order total', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const negOrder = await srv.request('/api/orders', {
      method: 'POST',
      body: {
        id: 'ord-b15-neg',
        items: [],
        subtotal: -999,
        discount: 0,
        tax: 0,
        serviceCharge: 0,
        total: -999,
        paymentMethod: 'cash',
        type: 'takeaway',
        status: 'completed',
      },
    });
    assert.ok(
      negOrder.status === 400 || negOrder.status === 422,
      `negative total must be rejected with 400 or 422, got ${negOrder.status}`
    );
  } finally {
    await srv.stop();
  }
});

test('B15b: QR customer order must always start as pending', async () => {
  const srv = await startTestServer();
  try {
    const qrOrder = await srv.request('/api/public/orders', {
      method: 'POST',
      body: {
        customerName: 'Guest',
        items: [{ menuItemId: 'menu-001', quantity: 1, totalItemPrice: 999 }],
        subtotal: 999,
        tax: 0,
        total: 999,
        status: 'completed',
        sessionToken: 'sess-b15-1',
      },
    });
    assert.equal(qrOrder.status, 201);
    assert.equal(qrOrder.json?.status, 'pending', 'QR customer order must always start as pending');
    assert.equal(qrOrder.json?.total, 25, 'QR customer order price must come from server menu');
  } finally {
    await srv.stop();
  }
});
