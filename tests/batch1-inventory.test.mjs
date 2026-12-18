import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] D4 Stock transfer (422 short vs success), count adjustment, negative-stock purchase cost reset, purchase void, supplier pay`, async () => {
    const srv = await driver.start({
      env: {
        TEST_PLATFORM_MODULES: JSON.stringify({ purchases: true, inventory: true, suppliers: true }),
      },
    });
    try {
      await srv.loginAs('admin');

      await srv.request('/api/warehouses', { method: 'POST', body: { id: 'wh-a', name: 'مخزن أ', location: 'A' } });
      await srv.request('/api/warehouses', { method: 'POST', body: { id: 'wh-b', name: 'مخزن ب', location: 'B' } });
      await srv.request('/api/settings', { method: 'POST', body: { salesWarehouseId: 'wh-a' } });

      await srv.request('/api/inventory', {
        method: 'POST',
        body: {
          id: 'inv-d4-1',
          nameAr: 'سكر D4',
          nameEn: 'D4 Sugar',
          unit: 'g',
          minLevel: 10,
          costPerUnit: 2,
          warehouseQuantities: { 'wh-a': 50, 'wh-b': 10 },
        },
      });

      // Transfer more than available -> 422 INSUFFICIENT_STOCK with zero movement
      const badTransfer = await srv.request('/api/stock/transfer', {
        method: 'POST',
        body: { itemId: 'inv-d4-1', fromWarehouseId: 'wh-a', toWarehouseId: 'wh-b', quantity: 51 },
      });
      assert.equal(badTransfer.status, 422);
      assert.equal(badTransfer.json.code, 'INSUFFICIENT_STOCK');

      // Valid transfer 20 from wh-a -> wh-b
      const okTransfer = await srv.request('/api/stock/transfer', {
        method: 'POST',
        body: { itemId: 'inv-d4-1', fromWarehouseId: 'wh-a', toWarehouseId: 'wh-b', quantity: 20, note: 'تحويل اختبار' },
      });
      assert.equal(okTransfer.status, 200);

      let inv = (await srv.request('/api/inventory')).json.find(i => i.id === 'inv-d4-1');
      assert.equal(inv.warehouseQuantities['wh-a'], 30);
      assert.equal(inv.warehouseQuantities['wh-b'], 30);

      // Stock count adjustment (wh-a actual 25 -> delta -5)
      const countRes = await srv.request('/api/stock/count', {
        method: 'POST',
        body: {
          warehouseId: 'wh-a',
          reason: 'جرد يومي',
          items: [{ itemId: 'inv-d4-1', actualQuantity: 25 }],
        },
      });
      assert.equal(countRes.status, 200);
      inv = (await srv.request('/api/inventory')).json.find(i => i.id === 'inv-d4-1');
      assert.equal(inv.warehouseQuantities['wh-a'], 25);

      // Negative stock item + purchase -> cost resets to purchase price
      await srv.request('/api/inventory', {
        method: 'POST',
        body: {
          id: 'inv-neg-1',
          nameAr: 'لبن سالب',
          nameEn: 'Neg Milk',
          unit: 'ml',
          minLevel: 0,
          costPerUnit: 1,
          warehouseQuantities: { 'wh-a': -10 },
        },
      });
      await srv.request('/api/suppliers', {
        method: 'POST',
        body: { id: 'sup-d4-1', name: 'مورد D4', phone: '01000000099', balance: 0 },
      });

      const purId = crypto.randomUUID();
      const purRes = await srv.request('/api/purchases', {
        method: 'POST',
        body: {
          id: purId,
          supplierId: 'sup-d4-1',
          warehouseId: 'wh-a',
          invoiceNumber: 'P-D4-1',
          paymentMethod: 'credit',
          items: [{ inventoryItemId: 'inv-neg-1', quantity: 100, cost: 3.5 }],
        },
      });
      assert.equal(purRes.status, 200);
      const negInv = (await srv.request('/api/inventory')).json.find(i => i.id === 'inv-neg-1');
      assert.equal(negInv.warehouseQuantities['wh-a'], 90);
      assert.equal(negInv.costPerUnit, 3.5, 'negative-stock purchase must reset costPerUnit to purchase price');

      // Supplier pay > balance -> 422; valid pay 150 cash -> balance 200 & statement
      const overPay = await srv.request('/api/suppliers/sup-d4-1/pay', {
        method: 'POST',
        body: { id: crypto.randomUUID(), amount: 500, paymentMethod: 'cash' },
      });
      assert.equal(overPay.status, 422);

      const shiftId = crypto.randomUUID();
      await srv.request('/api/shifts/open', { method: 'POST', body: { id: shiftId, startBalance: 500 } });
      const payRes = await srv.request('/api/suppliers/sup-d4-1/pay', {
        method: 'POST',
        body: { id: crypto.randomUUID(), amount: 150, paymentMethod: 'cash', shiftId, note: 'دفعة 150' },
      });
      assert.equal(payRes.status, 200);
      assert.equal(payRes.json.balance, 200);

      const stmt = await srv.request('/api/suppliers/sup-d4-1/statement');
      assert.equal(stmt.status, 200);
      assert.equal(stmt.json.supplier.balance, 200);
      assert.equal(stmt.json.entries.length, 2);

      // Purchase void reverses stock (-100 -> -10) and supplier balance (-350 -> -150)
      const purVoid = await srv.request(`/api/purchases/${purId}/void`, {
        method: 'POST',
        body: { reason: 'خطأ إدخال' },
      });
      assert.equal(purVoid.status, 200);
      const negInvAfterVoid = (await srv.request('/api/inventory')).json.find(i => i.id === 'inv-neg-1');
      assert.equal(negInvAfterVoid.warehouseQuantities['wh-a'], -10);

      // Ledger invariant: warehouse_quantities === SUM(stock_movements.delta)
      const movs = (await srv.request('/api/stock-movements')).json;
      const sumA = movs.filter(m => m.itemId === 'inv-d4-1' && m.warehouseId === 'wh-a').reduce((s, m) => s + m.delta, 0);
      const sumB = movs.filter(m => m.itemId === 'inv-d4-1' && m.warehouseId === 'wh-b').reduce((s, m) => s + m.delta, 0);
      assert.equal(Math.round(sumA * 10000) / 10000, 25);
      assert.equal(Math.round(sumB * 10000) / 10000, 30);
    } finally {
      await srv.stop();
    }
  });
}
