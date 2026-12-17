import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from '../helpers/server.mjs';
import { startPgTestServer } from '../helpers/pg.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

test('Batch 2 (2.1) — businessDate() uses Africa/Cairo 06:00 cutoff with DST support', async () => {
  const { businessDate } = await import('../../core/businessDate.mjs');
  // Winter (UTC+2)
  assert.equal(businessDate('2026-12-17T01:30:00+02:00'), '2026-12-16');
  assert.equal(businessDate('2026-12-17T05:59:59+02:00'), '2026-12-16');
  assert.equal(businessDate('2026-12-17T06:00:00+02:00'), '2026-12-17');
  // Summer DST (UTC+3)
  assert.equal(businessDate('2026-06-15T01:30:00+03:00'), '2026-06-14');
  assert.equal(businessDate('2026-06-15T05:59:59+03:00'), '2026-06-14');
  assert.equal(businessDate('2026-06-15T06:00:00+03:00'), '2026-06-15');
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] Batch 2 Gate 2.1 — Reports & Dashboard agree on netSales=320 with void, credit, discount, 01:30 AM Cairo sale, and profit excludes purchases`, async () => {
    const srv = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_PLATFORM_MODULES: JSON.stringify({ purchases: true, inventory: true, suppliers: true }),
      },
    });
    try {
      const admin = srv.createClient();
      assert.equal((await admin.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      const dev = await admin.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'B2-RPT' },
      });
      const code = dev.json.code;

      // Setup item (price 100, cost via recipe = 10 -> 100g @ 0.1)
      assert.equal((await admin.request('/api/inventory', {
        method: 'POST',
        body: { id: 'inv-b2-coffee', nameAr: 'بن', nameEn: 'Coffee', unit: 'g', costPerUnit: 0.1, minLevel: 10, warehouseQuantities: { 'wh-001': 1000 } },
      })).status, 200);
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'm-b2-100', nameAr: 'كابتشينو', nameEn: 'Cappuccino', basePrice: 100, cost: 10,
          categoryId: 'cat-001', available: true, variants: [], addons: [],
          recipe: [{ inventoryItemId: 'inv-b2-coffee', quantity: 100 }],
        },
      })).status, 200);
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'm-b2-80', nameAr: 'موكا', nameEn: 'Mocha', basePrice: 80, cost: 8,
          categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [],
        },
      })).status, 200);
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'm-b2-50', nameAr: 'عصير', nameEn: 'Juice', basePrice: 50, cost: 5,
          categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [],
        },
      })).status, 200);
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'm-b2-60', nameAr: 'وافل', nameEn: 'Waffle', basePrice: 60, cost: 6,
          categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [],
        },
      })).status, 200);

      assert.equal((await admin.request('/api/customers', {
        method: 'POST',
        body: { id: 'cust-b2-1', name: 'عميل تقرير', phone: '01099887766', balance: 0 },
      })).status, 200);
      assert.equal((await admin.request('/api/suppliers', {
        method: 'POST',
        body: { id: 'sup-b2-1', name: 'مورد تقرير', phone: '01011112222', balance: 0 },
      })).status, 200);

      const shiftId = crypto.randomUUID();
      assert.equal((await admin.request('/api/shifts/open', {
        method: 'POST',
        body: { id: shiftId, startBalance: 200 },
      })).status, 200);

      // Fixed winter business date: 2026-12-10
      const dayTime = '2026-12-10T14:00:00+02:00';
      const lateNightTime = '2026-12-11T01:30:00+02:00'; // 01:30 AM Cairo -> still businessDate 2026-12-10!

      // 1) Cash 100 (cogs = 10)
      const s1 = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000001`, createdAt: dayTime,
          source: 'pos', orderType: 'takeaway', shiftId,
          lines: [{ menuItemId: 'm-b2-100', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 100 },
        },
      });
      assert.equal(s1.status, 200);
      assert.equal(s1.json.businessDate, '2026-12-10');

      // 2) Credit 80
      const s2 = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000002`, createdAt: dayTime,
          source: 'pos', orderType: 'takeaway', shiftId, customerId: 'cust-b2-1',
          lines: [{ menuItemId: 'm-b2-80', quantity: 1, unitPriceShown: 80 }],
          payment: { method: 'credit' },
        },
      });
      assert.equal(s2.status, 200);

      // 3) Discounted sale: 100 - 10 = 90 (cogs = 10)
      const s3 = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000003`, createdAt: dayTime,
          source: 'pos', orderType: 'takeaway', shiftId, discount: 10,
          lines: [{ menuItemId: 'm-b2-100', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'instapay', received: 90 },
        },
      });
      assert.equal(s3.status, 200);
      assert.equal(s3.json.total, 90);

      // 4) Voided sale 60
      const s4Id = crypto.randomUUID();
      assert.equal((await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: s4Id, orderNumber: `${code}-000004`, createdAt: dayTime,
          source: 'pos', orderType: 'takeaway', shiftId,
          lines: [{ menuItemId: 'm-b2-60', quantity: 1, unitPriceShown: 60 }],
          payment: { method: 'cash', received: 60 },
        },
      })).status, 200);
      assert.equal((await admin.request(`/api/sales/${s4Id}/void`, {
        method: 'POST',
        body: { reason: 'خطأ كاشير', restock: true },
      })).status, 200);

      // 5) Late-night 01:30 AM Cairo sale 50 -> belongs to 2026-12-10
      const s5 = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000005`, createdAt: lateNightTime,
          source: 'pos', orderType: 'takeaway', shiftId,
          lines: [{ menuItemId: 'm-b2-50', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'cash', received: 50 },
        },
      });
      assert.equal(s5.status, 200);
      assert.equal(s5.json.businessDate, '2026-12-10', '01:30 AM Cairo sale must get businessDate 2026-12-10');

      // 6) Operating expense 25
      assert.equal((await admin.request('/api/cash/expense', {
        method: 'POST',
        body: { shiftId, amount: 25, note: 'ثلج', date: '2026-12-10' },
      })).status, 200);

      // 7) Purchase 200 (must NOT be counted as operating expense in profit)
      assert.equal((await admin.request('/api/purchases', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), invoiceNumber: 'PUR-B2-1', supplierId: 'sup-b2-1',
          date: '2026-12-10', paymentMethod: 'credit', warehouseId: 'wh-001',
          items: [{ inventoryItemId: 'inv-b2-coffee', quantity: 1000, unitCost: 0.2 }],
        },
      })).status, 200);

      const q = 'from=2026-12-10&to=2026-12-10';
      const [summary, sales, items, hours, cashiers, shifts, profit, ordersRes] = await Promise.all([
        admin.request(`/api/reports/summary?${q}`),
        admin.request(`/api/reports/sales?${q}`),
        admin.request(`/api/reports/items?${q}`),
        admin.request(`/api/reports/hours?${q}`),
        admin.request(`/api/reports/cashiers?${q}`),
        admin.request(`/api/reports/shifts?${q}`),
        admin.request(`/api/reports/profit?${q}`),
        admin.request('/api/orders'),
      ]);

      for (const r of [summary, sales, items, hours, cashiers, shifts, profit]) {
        assert.equal(r.status, 200, `Report endpoint failed: ${r.status} ${r.text}`);
      }

      // Single source of truth: netSales === 320 everywhere (100 + 80 + 90 + 50)
      assert.equal(summary.json.netSales, 320);
      assert.equal(sales.json.netSales, 320);
      assert.equal(profit.json.netSales, 320);
      assert.equal(cashiers.json.reduce((s, c) => s + c.netSales, 0), 320);
      assert.equal(shifts.json.reduce((s, sh) => s + sh.netSales, 0), 320);

      const ordersForDay = ordersRes.json.filter(o => o.status !== 'voided' && o.status !== 'cancelled' && o.businessDate === '2026-12-10');
      assert.equal(ordersForDay.reduce((s, o) => s + o.total, 0), 320);

      // Profit: 320 - 20 (cogs for two m-b2-100) - 25 (expense) = 275 (purchase 200 excluded!)
      assert.equal(profit.json.cogs, 20);
      assert.equal(profit.json.expenses, 25);
      assert.equal(profit.json.profit, 275);

      // Cashier gets 403 on reports (H12 / S9)
      const cashier = srv.createClient();
      await cashier.loginAs('cashier');
      assert.equal((await cashier.request(`/api/reports/summary?${q}`)).status, 403);
    } finally {
      await srv.stop();
    }
  });
}
