import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { sendToTable, tabLines, tabSignature } from '../features/pos/tableTabs.ts';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

async function setupAdminAndShift(srv, label) {
  const admin = srv.createClient();
  assert.equal((await admin.request('/api/auth/login', {
    method: 'POST',
    body: { username: 'elmashad', password: 'TestAdmin!123' },
  })).status, 200);
  const dev = await admin.request('/api/devices/register', {
    method: 'POST',
    body: { deviceKey: crypto.randomUUID(), label },
  });
  const shiftId = crypto.randomUUID();
  assert.equal((await admin.request('/api/shifts/open', {
    method: 'POST',
    body: { id: shiftId, startBalance: 200 },
  })).status, 200);
  return { admin, code: dev.json.code, shiftId };
}

test('2.2-2 & 2.2-6 unit: proportional split discount sums to exact piaster & barcode matching', async () => {
  const { allocateSplitDiscount, computeDiscountAmount } = await import('../core/discounts.mjs');
  // 10% of 100 = 10
  assert.equal(computeDiscountAmount(100, 'percent', 10), 10);
  // 10 EGP split across [33.33, 33.33, 33.34] sums to exact 10.00
  const parts = allocateSplitDiscount(10, [33.33, 33.33, 33.34]);
  const sum = Math.round(parts.reduce((s, x) => s + x * 100, 0)) / 100;
  assert.equal(sum, 10);

  const { normalizeBarcode, findMenuItemByBarcode } = await import('../core/barcode.mjs');
  assert.equal(normalizeBarcode('  6221000012345 \r\n'), '6221000012345');
  const found = findMenuItemByBarcode([{ id: 'm1', barcode: '6221000012345' }], '6221000012345');
  assert.equal(found?.id, 'm1');
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] Batch 2.2 (1,2,4,6,7,8): table void-line, 10% discount money gate, kitchen_status, barcode, gaming cafe orders, call_number & feature guards`, async () => {
    const srv = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_PLATFORM_MODULES: JSON.stringify({ kitchen: true, playstation: true, tables: true }),
      },
    });
    try {
      const { admin, code, shiftId } = await setupAdminAndShift(srv, 'B2-FEAT');
      const cashier = srv.createClient();
      await cashier.loginAs('cashier');
      const cashierShiftId = crypto.randomUUID();
      assert.equal((await cashier.request('/api/shifts/open', {
        method: 'POST',
        body: { id: cashierShiftId, startBalance: 0 },
      })).status, 200);

      // Menu item with unique barcode (2.2-6)
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'b2-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 100, cost: 10,
          categoryId: 'cat-001', available: true, barcode: '6220001112223',
          variants: [], addons: [], recipe: [],
        },
      })).status, 200);
      // Duplicate barcode must be rejected with 409/422
      const dupBc = await admin.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'b2-tea-dup', nameAr: 'شاي2', nameEn: 'Tea2', basePrice: 20, cost: 2,
          categoryId: 'cat-001', available: true, barcode: '6220001112223',
          variants: [], addons: [], recipe: [],
        },
      });
      assert.ok(dupBc.status === 409 || dupBc.status === 422, `Duplicate barcode must fail, got ${dupBc.status}`);

      // 2.2-1: Void item from open table tab (admin only with reason; cashier gets 403)
      const teaLine = { id: 'b2-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 100, quantity: 2, selectedAddons: [], notes: '', totalItemPrice: 100 };
      const tOpen = sendToTable({ id: 't-b2-1', name: 'T-B2-1', capacity: 4, status: 'available' }, [teaLine], new Date().toISOString(), 'b-void-1').value;
      const postT = await admin.request('/api/tables', { method: 'POST', body: tOpen });
      assert.equal(postT.status, 200);
      const lineId = postT.json.tab.batches[0].lines[0].lineId;

      // Cashier forbidden from voiding table line
      const cashierVoid = await cashier.request('/api/tables/t-b2-1/void-line', {
        method: 'POST',
        body: { lineId, reason: 'تجربة' },
      });
      assert.equal(cashierVoid.status, 403);

      // Admin without reason -> 422
      const noReasonVoid = await admin.request('/api/tables/t-b2-1/void-line', {
        method: 'POST',
        body: { lineId, reason: '' },
      });
      assert.equal(noReasonVoid.status, 422);

      // Admin with reason -> 200, line marked voided (visible to kitchen), excluded from tabLines
      const okVoid = await admin.request('/api/tables/t-b2-1/void-line', {
        method: 'POST',
        body: { lineId, reason: 'العميل غيّر رأيه' },
      });
      assert.equal(okVoid.status, 200);
      assert.equal(okVoid.json.tab.batches[0].lines[0].voided, true);
      assert.equal(tabLines(okVoid.json).length, 0);

      // 2.2-2: Cashier discount <= 10% allowed (Q7), > 10% rejected with 403
      const cashierDiscOk = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000001`,
          source: 'pos', orderType: 'takeaway', shiftId: cashierShiftId,
          discountType: 'percent', discountValue: 10, discountReason: 'خصم كاشير',
          lines: [{ menuItemId: 'b2-tea', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 90 },
        },
      });
      assert.equal(cashierDiscOk.status, 200, `Cashier 10% discount should succeed, got ${cashierDiscOk.status}: ${cashierDiscOk.text}`);
      assert.equal(cashierDiscOk.json.discount, 10);
      assert.equal(cashierDiscOk.json.total, 90);
      // 2.2-8: Daily call number starts at 1 and increments
      assert.equal(cashierDiscOk.json.callNumber, 1);

      const cashierDiscTooHigh = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000002`,
          source: 'pos', orderType: 'takeaway', shiftId: cashierShiftId,
          discountType: 'percent', discountValue: 15, discountReason: 'أكتر من الحد',
          lines: [{ menuItemId: 'b2-tea', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 85 },
        },
      });
      assert.equal(cashierDiscTooHigh.status, 403, 'Cashier >10% discount must be 403');

      // 2.2-4: Kitchen status independent of payment status
      const orderId = cashierDiscOk.json.id;
      const ksRes = await cashier.request(`/api/orders/${orderId}/kitchen-status`, {
        method: 'PUT',
        body: { kitchenStatus: 'preparing' },
      });
      assert.equal(ksRes.status, 200);
      assert.equal(ksRes.json.kitchenStatus, 'preparing');

      // 2.2-7: Cafe items on gaming session -> single invoice (gaming charge + cafe tab)
      assert.equal((await admin.request('/api/gaming/devices', {
        method: 'POST',
        body: { id: 'ps-b2-1', name: 'PS-B2', type: 'playstation', hourlyRate: 60, status: 'available' },
      })).status, 200);
      const startTime = new Date(Date.now() - 60 * 60_000).toISOString(); // 60 mins = 60 EGP
      assert.equal((await admin.request('/api/gaming/sessions', {
        method: 'POST',
        body: { id: 'gs-b2-1', deviceId: 'ps-b2-1', deviceName: 'PS-B2', deviceType: 'playstation', hourlyRate: 60, startTime, status: 'active' },
      })).status, 200);
      const tabRes = await admin.request('/api/gaming/sessions/gs-b2-1/tab', {
        method: 'PUT',
        body: { lines: [{ menuItemId: 'b2-tea', quantity: 1, totalItemPrice: 1 }] }, // tampered price=1 must be ignored (S1)
      });
      assert.equal(tabRes.status, 200);
      assert.equal(tabRes.json.tab[0].totalItemPrice, 100, 'Gaming cafe item must be server-priced at 100');

      const endTime = new Date(new Date(startTime).getTime() + 60 * 60_000).toISOString();
      const gsSale = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000003`,
          source: 'gaming', orderType: 'gaming', shiftId,
          gamingSessionId: 'gs-b2-1', endTime,
          payment: { method: 'cash', received: 160 },
        },
      });
      assert.equal(gsSale.status, 200, `Gaming checkout failed: ${gsSale.status} ${gsSale.text}`);
      assert.equal(gsSale.json.total, 160, 'Gaming 60 + Cafe 100 must equal single invoice 160');
      assert.equal(gsSale.json.callNumber, 2);
    } finally {
      await srv.stop();
    }
  });
}
