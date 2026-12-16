import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] D3 Money gate (210, +10, +50, 40, 120), statement, void, and idempotency`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      await srv.loginAs('admin');
      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'D3-POS' },
      });
      const code = dev.json.code;

      for (const [id, price] of [['d3-100', 100], ['d3-50', 50], ['d3-70', 70]]) {
        await srv.request('/api/menu', {
          method: 'POST',
          body: { id, nameAr: id, nameEn: id, basePrice: price, cost: 0, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
        });
      }
      await srv.request('/api/customers', {
        method: 'POST',
        body: { id: 'd3-cust-1', name: 'عميل D3', phone: '01000000010', balance: 0 },
      });

      const baseSum = (await srv.request('/api/treasury/summary')).json;
      const shiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: shiftId, startBalance: 200 } })).status, 200);

      // Duplicate open shift for same user rejected with 409
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: crypto.randomUUID(), startBalance: 0 } })).status, 409);

      const sale1Id = crypto.randomUUID();
      const s1Payload = {
        id: sale1Id,
        orderNumber: `${code}-000001`,
        source: 'pos',
        lines: [{ menuItemId: 'd3-100', quantity: 1, unitPriceShown: 100 }],
        payment: { method: 'cash', received: 100 },
        orderType: 'takeaway',
        shiftId,
      };
      assert.equal((await srv.request('/api/sales', { method: 'POST', body: s1Payload })).status, 200);
      assert.equal((await srv.request('/api/sales', { method: 'POST', body: s1Payload })).status, 200);

      assert.equal((await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-000002`,
          source: 'pos',
          lines: [{ menuItemId: 'd3-50', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'instapay' },
          orderType: 'takeaway',
          shiftId,
        },
      })).status, 200);

      assert.equal((await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-000003`,
          source: 'pos',
          lines: [{ menuItemId: 'd3-70', quantity: 1, unitPriceShown: 70 }],
          payment: { method: 'credit' },
          customerId: 'd3-cust-1',
          orderType: 'takeaway',
          shiftId,
        },
      })).status, 200);

      // Collect > balance rejected 422
      assert.equal((await srv.request('/api/customers/d3-cust-1/collect', {
        method: 'POST',
        body: { id: crypto.randomUUID(), amount: 71, paymentMethod: 'cash', shiftId },
      })).status, 422);

      // Collect 30 cash (+ replay)
      const colBody = { id: crypto.randomUUID(), amount: 30, paymentMethod: 'cash', shiftId, note: 'تحصيل 30' };
      assert.equal((await srv.request('/api/customers/d3-cust-1/collect', { method: 'POST', body: colBody })).status, 200);
      assert.equal((await srv.request('/api/customers/d3-cust-1/collect', { method: 'POST', body: colBody })).status, 200);

      // Expense 20
      assert.equal((await srv.request('/api/cash/expense', {
        method: 'POST',
        body: { id: crypto.randomUUID(), shiftId, amount: 20, note: 'مصروف' },
      })).status, 200);

      // Void without reason rejected 422
      assert.equal((await srv.request(`/api/sales/${sale1Id}/void`, {
        method: 'POST',
        body: { reason: '', restock: false },
      })).status, 422);

      // Void 100 cash (+ double void idempotent)
      const v1 = await srv.request(`/api/sales/${sale1Id}/void`, {
        method: 'POST',
        body: { reason: 'مرتجع', restock: false, shiftId },
      });
      assert.equal(v1.status, 200);
      const v2 = await srv.request(`/api/sales/${sale1Id}/void`, {
        method: 'POST',
        body: { reason: 'مرتجع', restock: false, shiftId },
      });
      assert.equal(v2.status, 200);

      const close = await srv.request(`/api/shifts/${shiftId}/close`, {
        method: 'POST',
        body: { actualBalance: 210 },
      });
      assert.equal(close.status, 200);
      assert.equal(close.json.expectedBalance, 210);
      assert.equal(close.json.variance, 0);
      assert.equal(close.json.netSales, 120);

      const afterSum = (await srv.request('/api/treasury/summary')).json;
      assert.equal(Math.round((afterSum.cashBalance - baseSum.cashBalance) * 100) / 100, 10);
      assert.equal(Math.round((afterSum.instapayBalance - baseSum.instapayBalance) * 100) / 100, 50);

      const stmt = await srv.request('/api/customers/d3-cust-1/statement');
      assert.equal(stmt.status, 200);
      assert.equal(stmt.json.customer.balance, 40);
      assert.equal(stmt.json.entries.length, 2);
      assert.equal(stmt.json.entries[1].balanceAfter, 40);
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] D3 Edge cases: price drift 409 vs offline, closed shift late sync, payment-method change, gaming server total`, async () => {
    const srv = await driver.start();
    try {
      const admin = srv.createClient();
      const cashier = srv.createClient();
      await admin.loginAs('admin');
      await cashier.loginAs('cashier');

      const shiftId = crypto.randomUUID();
      assert.equal((await cashier.request('/api/shifts/open', { method: 'POST', body: { id: shiftId, startBalance: 100 } })).status, 200);

      // Online price drift -> 409 PRICE_CHANGED
      const driftRes = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: '01-000001',
          createdAt: new Date().toISOString(),
          source: 'pos',
          lines: [{ menuItemId: 'menu-001', quantity: 1, unitPriceShown: 20 }],
          payment: { method: 'cash', received: 20 },
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(driftRes.status, 409);
      assert.equal(driftRes.json.code, 'PRICE_CHANGED');

      // Offline (>2 min old) with price drift -> accepted & audited
      const offlineTime = new Date(Date.now() - 5 * 60_000).toISOString();
      const offSale = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: '01-000002',
          createdAt: offlineTime,
          source: 'pos',
          lines: [{ menuItemId: 'menu-001', quantity: 1, unitPriceShown: 20 }],
          payment: { method: 'cash', received: 20 },
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(offSale.status, 200);
      assert.equal(offSale.json.total, 20);

      // Close shift (expected = 120), then late offline sale 25 arrives on closed shift
      const closed = await cashier.request(`/api/shifts/${shiftId}/close`, {
        method: 'POST',
        body: { actualBalance: 120 },
      });
      assert.equal(closed.status, 200);
      assert.equal(closed.json.expectedBalance, 120);

      const lateSaleId = crypto.randomUUID();
      const late = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: lateSaleId,
          orderNumber: '01-000003',
          createdAt: offlineTime,
          source: 'pos',
          lines: [{ menuItemId: 'menu-001', quantity: 1, unitPriceShown: 25 }],
          payment: { method: 'cash', received: 25 },
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(late.status, 200);

      const shifts = (await admin.request('/api/shifts')).json;
      const updatedShift = shifts.find(s => s.id === shiftId);
      assert.equal(updatedShift.expectedBalance, 145);
      assert.equal(updatedShift.modifiedAfterClose, true);

      // Cashier cannot change payment method -> 403; Admin changes cash -> instapay
      assert.equal((await cashier.request(`/api/sales/${lateSaleId}/payment-method`, {
        method: 'POST',
        body: { paymentMethod: 'instapay' },
      })).status, 403);

      const pmChange = await admin.request(`/api/sales/${lateSaleId}/payment-method`, {
        method: 'POST',
        body: { paymentMethod: 'instapay' },
      });
      assert.equal(pmChange.status, 200);

      // Gaming session server calculation (60 minutes @ 60/hr = 60, even if client doesn't send price)
      const shift2 = crypto.randomUUID();
      await admin.request('/api/shifts/open', { method: 'POST', body: { id: shift2, startBalance: 0 } });
      const start = new Date(Date.now() - 60 * 60_000).toISOString();
      const gsId = crypto.randomUUID();
      await admin.request('/api/gaming/sessions', {
        method: 'POST',
        body: {
          id: gsId,
          deviceId: 'dev-ps-1',
          deviceName: 'PS5-1',
          deviceType: 'playstation',
          hourlyRate: 60,
          startTime: start,
          status: 'active',
        },
      });
      const gSale = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: '01-000004',
          source: 'gaming',
          gamingSessionId: gsId,
          payment: { method: 'instapay' },
          shiftId: shift2,
        },
      });
      assert.equal(gSale.status, 200);
      assert.ok(gSale.json.total >= 60 && gSale.json.total <= 62);
    } finally {
      await srv.stop();
    }
  });
}

test('[SQLite] D3 .data copy migration preserves 13 orders (2722) and customer/supplier balances (34250, 34000)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-d3-data-'));
  const copyDb = path.join(tmpDir, 'copy.db');
  for (const s of ['', '-wal', '-shm']) {
    if (fs.existsSync('.data/elmashad.db' + s)) {
      fs.copyFileSync('.data/elmashad.db' + s, copyDb + s);
    }
  }
  const rawDb = new DatabaseSync(copyDb);
  const parsed = JSON.parse(rawDb.prepare('SELECT data FROM app_settings WHERE id=1').get().data);
  const adminUser = parsed.adminUsername || 'elmashad';
  const adminPass = parsed.adminPassword;
  const preOrders = rawDb.prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS sum_total FROM orders').get();
  const preCust = rawDb.prepare('SELECT COALESCE(SUM(balance), 0) AS sum_bal FROM customers').get();
  const preSup = rawDb.prepare('SELECT COALESCE(SUM(balance), 0) AS sum_bal FROM suppliers').get();
  rawDb.close();
  assert.ok(preOrders.cnt >= 13 && preOrders.sum_total >= 2722);

  const srv = await startTestServer({ seedDbPath: copyDb });
  try {
    const login = await srv.login(adminUser, adminPass);
    assert.equal(login.status, 200);

    const orders = (await srv.request('/api/orders')).json;
    const customers = (await srv.request('/api/customers')).json;
    const suppliers = (await srv.request('/api/suppliers')).json;

    assert.equal(orders.length, preOrders.cnt);
    assert.equal(orders.reduce((s, o) => s + o.total, 0), preOrders.sum_total);
    assert.equal(customers.reduce((s, c) => s + c.balance, 0), preCust.sum_bal);
    assert.equal(suppliers.reduce((s, sup) => s + sup.balance, 0), preSup.sum_bal);

    // Check opening party_ledger created for customers with balance
    const custWithBal = customers.find(c => c.balance > 0);
    const stmt = await srv.request(`/api/customers/${custWithBal.id}/statement`);
    assert.equal(stmt.status, 200);
    assert.equal(stmt.json.entries.length, 1);
    assert.equal(stmt.json.entries[0].kind, 'opening');
    assert.equal(stmt.json.entries[0].balanceAfter, custWithBal.balance);
  } finally {
    await srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
