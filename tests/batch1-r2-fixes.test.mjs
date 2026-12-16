import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { buildSalePayloadFromOrder } from '../core/salePayload.mjs';
import { sendToTable, tabSignature, tabLines } from '../features/pos/tableTabs.ts';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

test('B1-R2-1: DataContext only shows full-screen loading on first load, and POS clears cart immediately after sale', () => {
  const dcSrc = fs.readFileSync(path.resolve('context/DataContext.tsx'), 'utf8');
  assert.match(dcSrc, /hasLoadedOnceRef/, 'DataContext must guard setIsLoading(true) with hasLoadedOnceRef');
  assert.match(dcSrc, /if\s*\(\s*!hasLoadedOnceRef\.current\s*\)\s*setIsLoading\(true\)/);

  const posSrc = fs.readFileSync(path.resolve('pages/POS.tsx'), 'utf8');
  const finalizeBlock = posSrc.slice(
    posSrc.indexOf('const finalizeOrder'),
    posSrc.indexOf('const startNewOrder')
  );
  const clearIdx = finalizeBlock.indexOf('clearCart()');
  const modalIdx = finalizeBlock.indexOf('setShowSuccessModal(true)');
  assert.ok(clearIdx > 0 && modalIdx > clearIdx, 'POS finalizeOrder must call clearCart() immediately before setShowSuccessModal(true)');
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R2-2: Q3 zero tax & zero service charge even when app_settings has serviceRate=0.12, taxRate=0.14`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      assert.equal((await srv.request('/api/settings', {
        method: 'POST',
        body: { restaurantNameAr: 'M4D CAFE', taxRate: 0.14, serviceRate: 0.12 },
      })).status, 200);

      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'R2-2-POS' } });
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r22-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const teaLine = { id: 'r22-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const tabRes = sendToTable({ id: 't-r22', name: 'T-22', capacity: 4, status: 'available' }, [teaLine], new Date().toISOString(), 'b-r22');
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tabRes.value })).status, 200);

      const shId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);

      const saleRes = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'table',
          type: 'dine-in',
          tableId: 't-r22',
          tableName: 'T-22',
          tableSignature: tabSignature(tabRes.value),
          paymentMethod: 'cash',
          amountReceived: 18,
          items: [teaLine],
        }, shId),
      });
      assert.equal(saleRes.status, 200);
      assert.equal(saleRes.json.tax, 0);
      assert.equal(saleRes.json.serviceCharge, 0);
      assert.equal(saleRes.json.total, 18);

      const qrRes = await srv.request('/api/public/orders', {
        method: 'POST',
        body: { tableNumber: 'T-22', sessionToken: 'sess-r22', items: [{ menuItemId: 'r22-tea', quantity: 1 }] },
      });
      assert.equal(qrRes.status, 201);
      assert.equal(qrRes.json.tax, 0);
      assert.equal(qrRes.json.total, 18);
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R2-3: POS, PlayStation, and Billiard never rely on navigator.onLine and close table/session via createSale/addOrder syncState', () => {
  for (const rel of ['pages/POS.tsx', 'pages/Gaming/PlayStation.tsx', 'pages/Gaming/Billiard.tsx']) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(/navigator\.onLine/.test(src), false, `${rel} must not use navigator.onLine`);
  }
  const dcSrc = fs.readFileSync(path.resolve('context/DataContext.tsx'), 'utf8');
  assert.match(dcSrc, /syncState:\s*'saved'\s*\|\s*'queued'/);
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R2-4: split bill with new items in cart saves table first so signature matches server`, async () => {
    const posSrc = fs.readFileSync(path.resolve('pages/POS.tsx'), 'utf8');
    assert.match(posSrc, /saveTableNow/, 'POS.tsx must await saveTableNow when cart has new items before split/checkout');

    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'R2-4-POS' } });
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r24-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r24-coffee', nameAr: 'قهوة', nameEn: 'Coffee', basePrice: 25, cost: 5, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const teaLine = { id: 'r24-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const coffeeLine = { id: 'r24-coffee', nameAr: 'قهوة', nameEn: 'Coffee', basePrice: 25, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 25 };

      const t1 = sendToTable({ id: 't-r24', name: 'T-24', capacity: 4, status: 'available' }, [teaLine], new Date().toISOString(), 'b-1').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: t1 })).status, 200);

      // Simulate new cart item added before split: sendToTable + PUT /api/tables/:id
      const t2 = sendToTable(t1, [coffeeLine], new Date().toISOString(), 'b-2').value;
      assert.equal((await srv.request('/api/tables/t-r24', { method: 'PUT', body: t2 })).status, 200);

      const shId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);

      const splitRes = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'split',
          type: 'dine-in',
          tableId: 't-r24',
          tableName: 'T-24',
          tableSignature: tabSignature(t2),
          tableSplit: true,
          tablePaidItems: [coffeeLine],
          paymentMethod: 'cash',
          amountReceived: 25,
          items: [coffeeLine],
        }, shId),
      });
      assert.equal(splitRes.status, 200);

      const tablesAfter = await srv.request('/api/tables');
      const remaining = tabLines(tablesAfter.json.find(t => t.id === 't-r24'));
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].id, 'r24-tea');
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R2-5: open table items use stored server tab price even after menu price changes`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'R2-5-POS' } });
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r25-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const teaLine = { id: 'r25-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 2, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const tOpen = sendToTable({ id: 't-r25', name: 'T-25', capacity: 4, status: 'available' }, [teaLine], new Date().toISOString(), 'b-25').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tOpen })).status, 200);

      // Admin changes menu price from 18 -> 20 while table is open
      assert.equal((await srv.request('/api/menu/r25-tea', {
        method: 'PUT',
        body: { id: 'r25-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const shId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);

      // Paying table succeeds at stored tab price (18 * 2 = 36), NOT 409 PRICE_CHANGED
      const payRes = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'table',
          type: 'dine-in',
          tableId: 't-r25',
          tableName: 'T-25',
          tableSignature: tabSignature(tOpen),
          paymentMethod: 'cash',
          amountReceived: 36,
          items: [teaLine],
        }, shId),
      });
      assert.equal(payRes.status, 200, `Expected 200 at stored tab price, got ${payRes.status}: ${payRes.text}`);
      assert.equal(payRes.json.total, 36);
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R2-6: table.signature is always sent (even '') and server returns 422 if missing, 409 if empty when tab exists`, async () => {
    const pEmpty = buildSalePayloadFromOrder({
      id: 'ord-r26',
      orderNumber: '01-000001',
      source: 'table',
      type: 'dine-in',
      tableId: 't-r26',
      tableName: 'T-26',
      tableSignature: '',
      paymentMethod: 'cash',
      amountReceived: 10,
      items: [{ id: 'r26-tea', basePrice: 10, quantity: 1, totalItemPrice: 10 }],
    }, 'sh-1');
    assert.equal(pEmpty.table?.signature, '', 'buildSalePayloadFromOrder must always include signature even when empty string');

    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'R2-6-POS' } });
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r26-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const tea3 = { id: 'r26-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 3, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const tOpen = sendToTable({ id: 't-r26', name: 'T-26', capacity: 4, status: 'available' }, [tea3], new Date().toISOString(), 'b-26').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tOpen })).status, 200);

      const shId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);

      // Missing signature -> 422
      const missingSig = await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'table',
          orderType: 'dine_in',
          shiftId: shId,
          table: { id: 't-r26', name: 'T-26' },
          payment: { method: 'cash', received: 18 },
          lines: [{ menuItemId: 'r26-tea', quantity: 1, unitPriceShown: 18 }],
        },
      });
      assert.equal(missingSig.status, 422);

      // Empty signature when table actually has 54 tab -> 409 TABLE_CHANGED, and 54 tab stays intact!
      const staleEmptySig = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000002`,
          source: 'table',
          type: 'dine-in',
          tableId: 't-r26',
          tableName: 'T-26',
          tableSignature: '',
          paymentMethod: 'cash',
          amountReceived: 18,
          items: [{ id: 'r26-tea', basePrice: 18, quantity: 1, totalItemPrice: 18 }],
        }, shId),
      });
      assert.equal(staleEmptySig.status, 409);
      assert.equal(staleEmptySig.json.code, 'TABLE_CHANGED');

      const tblAfter = (await srv.request('/api/tables')).json.find(t => t.id === 't-r26');
      assert.equal(tblAfter.status, 'occupied');
      assert.equal(tabLines(tblAfter)[0].quantity, 3);
    } finally {
      await srv.stop();
    }
  });
}
