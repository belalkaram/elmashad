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

test('C1: posting a new sale with an existing id must not overwrite the old order', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-c1', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);

    const first = await srv.request('/api/sales', {
      method: 'POST',
      body: {
        id: 'sale-c1-1',
        orderNumber: '01-000001',
        lines: [{ menuItemId: 'menu-001', quantity: 1, unitPriceShown: 25 }],
        payment: { method: 'cash', received: 25 },
        orderType: 'takeaway',
        shiftId: 'sh-c1',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
    });
    assert.equal(first.status, 200);

    const second = await srv.request('/api/sales', {
      method: 'POST',
      body: {
        id: 'sale-c1-1',
        orderNumber: '01-000001',
        lines: [{ menuItemId: 'menu-002', quantity: 2, unitPriceShown: 35 }],
        payment: { method: 'cash', received: 70 },
        orderType: 'takeaway',
        shiftId: 'sh-c1',
        createdAt: '2026-01-02T10:00:00.000Z',
      },
    });
    assert.equal(second.status, 409, 'duplicate sale id with different content must be rejected with 409');

    const list = await srv.request('/api/orders');
    assert.equal(list.status, 200);
    const saved = list.json.find(o => o.id === 'sale-c1-1');
    assert.equal(saved.total, 25, 'original order total must remain intact');
  } finally {
    await srv.stop();
  }
});

test('B4: voiding a sale reverses its treasury transaction', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-b4', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);

    const saleRes = await srv.request('/api/sales', {
      method: 'POST',
      body: {
        id: 'ord-b4-1',
        orderNumber: '01-000002',
        lines: [{ menuItemId: 'menu-001', quantity: 2, unitPriceShown: 25 }],
        payment: { method: 'cash', received: 50 },
        orderType: 'takeaway',
        shiftId: 'sh-b4',
      },
    });
    assert.equal(saleRes.status, 200);

    const voidRes = await srv.request('/api/sales/ord-b4-1/void', {
      method: 'POST',
      body: { reason: 'مرتجع اختبار', restock: false, shiftId: 'sh-b4' },
    });
    assert.equal(voidRes.status, 200);

    const sumRes = await srv.request('/api/treasury/summary');
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.json.cashBalance, 0, 'treasury cash balance must net to 0 after void');
  } finally {
    await srv.stop();
  }
});

test('B15a: server must reject negative quantity/discount on sale', async () => {
  const srv = await startTestServer();
  try {
    await srv.loginAs('admin');
    const shiftRes = await srv.request('/api/shifts/open', { method: 'POST', body: { id: 'sh-b15', startBalance: 0 } });
    assert.equal(shiftRes.status, 200);

    const negOrder = await srv.request('/api/sales', {
      method: 'POST',
      body: {
        id: 'ord-b15-neg',
        lines: [{ menuItemId: 'menu-001', quantity: -1 }],
        payment: { method: 'cash', received: 0 },
        orderType: 'takeaway',
        shiftId: 'sh-b15',
      },
    });
    assert.ok(
      negOrder.status === 400 || negOrder.status === 422,
      `negative quantity must be rejected with 400 or 422, got ${negOrder.status}`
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
