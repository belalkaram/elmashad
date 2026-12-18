import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { buildSalePayloadFromOrder } from '../core/salePayload.mjs';
import { sendToTable, tabSignature, tabLines } from '../features/pos/tableTabs.ts';
import { processQueueItems } from '../services/syncQueueLogic.mjs';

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

  test(`[${driver.name}] B1-R2-7, R2-8, R2-10, R2-11: idempotency outside tx, cashier shifts scoped, split removes billed lines (no paidItems), dine-in unified`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      // B1-R2-7: First POST /api/sales fails 422 before tx or inside tx -> second valid POST /api/sales must succeed 200 (not 500 no such table)
      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'R2-7-POS' } });
      const code = dev.json.code;
      const badSale = await srv.request('/api/sales', {
        method: 'POST',
        body: { id: crypto.randomUUID(), orderNumber: `${code}-000001`, shiftId: 'missing-shift', payment: { method: 'cash', received: 10 }, lines: [{ menuItemId: 'missing', quantity: 1 }] },
      });
      assert.equal(badSale.status, 422);

      // Create menu + cashier + shifts
      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r210-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r210-steak', nameAr: 'ستيك', nameEn: 'Steak', basePrice: 90, cost: 40, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await srv.request('/api/employees', {
        method: 'POST',
        body: { id: 'r28-emp', nameAr: 'كاشير 8', nameEn: 'Cashier 8', role: 'cashier', username: 'r28cash', password: 'Pass123!8', phone: '0108', salary: 3000, active: true },
      })).status, 200);

      const adminSh = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: adminSh, startBalance: 100 } })).status, 200);

      // B1-R2-10 & R2-11: Open table with 1x Tea (18) + 1x Steak (90), split-pay 1x Tea while sending bogus paidItems -> only Tea is removed; type === 'dine-in'
      const teaLine = { id: 'r210-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const steakLine = { id: 'r210-steak', nameAr: 'ستيك', nameEn: 'Steak', basePrice: 90, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 90 };
      const tOpen = sendToTable({ id: 't-r210', name: 'T-210', capacity: 4, status: 'available' }, [teaLine, steakLine], new Date().toISOString(), 'b-210').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tOpen })).status, 200);

      const splitPayload = buildSalePayloadFromOrder({
        id: crypto.randomUUID(),
        orderNumber: `${code}-000002`,
        source: 'split',
        type: 'dine-in',
        tableId: 't-r210',
        tableName: 'T-210',
        tableSignature: tabSignature(tOpen),
        tableSplit: true,
        paymentMethod: 'cash',
        amountReceived: 18,
        items: [teaLine],
      }, adminSh);
      assert.equal('paidItems' in (splitPayload.table || {}), false, 'buildSalePayloadFromOrder must not send paidItems');
      assert.equal(splitPayload.orderType, 'dine-in');

      // Inject bogus paidItems in raw body to verify server ignores it and removes billed lines only
      const splitRes = await srv.request('/api/sales', {
        method: 'POST',
        body: { ...splitPayload, table: { ...splitPayload.table, paidItems: [steakLine] } },
      });
      assert.equal(splitRes.status, 200);
      assert.equal(splitRes.json.type, 'dine-in');

      const tblAfterSplit = (await srv.request('/api/tables')).json.find(t => t.id === 't-r210');
      const rem = tabLines(tblAfterSplit);
      assert.equal(rem.length, 1);
      assert.equal(rem[0].id, 'r210-steak', 'Server must remove billed Tea, not bogus paidItems Steak');

      // B1-R2-8: Cashier GET /api/shifts and GET /api/sync/pull only return own shifts
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'r28cash', password: 'Pass123!8' } })).status, 200);
      const cashSh = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: cashSh, startBalance: 50 } })).status, 200);
      const cashShifts = await srv.request('/api/shifts');
      assert.deepEqual(cashShifts.json.map(s => s.id), [cashSh]);
      const cashPull = await srv.request('/api/sync/pull');
      assert.deepEqual(cashPull.json.shifts.map(s => s.id), [cashSh]);
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R2-8 UI, R2-9 queue owner, R2-12 once-only migration & engines', () => {
  // R2-8: POS.tsx & Layout.tsx must not display expected balance before actual balance input
  const posSrc = fs.readFileSync(path.resolve('pages/POS.tsx'), 'utf8');
  const layoutSrc = fs.readFileSync(path.resolve('components/Layout.tsx'), 'utf8');
  assert.equal(/activeShift\.startBalance\s*\+\s*activeShift\.totalSales/.test(posSrc), false, 'POS.tsx must not show expected balance before blind close');
  assert.equal(/activeShift\.startBalance\s*\+\s*activeShift\.totalSales/.test(layoutSrc), false, 'Layout.tsx must not show expected balance before blind close');

  // R2-12: schema_migrations guard for d3_legacy_open_shifts & engines.node >= 22.12.0
  const d3Src = fs.readFileSync(path.resolve('server/lib/d3Schema.js'), 'utf8');
  assert.match(d3Src, /d3_legacy_open_shifts/);
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  // Pinned to 22.x so Vercel does not pick Node 26 (better-sqlite3 has no binary for it); must stay >= 22.12.
  assert.match(pkg.engines?.node ?? '', /^(>=22\.12\.0|22\.x)$/);
});

test('B1-R2-9: queued sale waits for its ownerUserId when another cashier is logged in', async () => {
  const storeMap = new Map([
    ['sq-c1', {
      id: 'sq-c1',
      recordKey: 'sales:o1',
      entity: 'sales',
      operation: 'create',
      ownerUserId: 'usr-c1',
      timestamp: 100,
      retries: 0,
      status: 'pending',
      data: { id: 'o1' },
    }],
  ]);
  const store = {
    all: () => Array.from(storeMap.values()),
    save: async (it) => { storeMap.set(it.id, it); },
    remove: async (id) => { storeMap.delete(id); },
  };

  let execCalls = 0;
  // Another cashier (usr-c2) drains queue -> must skip usr-c1 item without 403 / needs_review
  const rOther = await processQueueItems(store.all(), async () => { execCalls += 1; }, store, { userId: 'usr-c2', role: 'cashier' });
  assert.equal(execCalls, 0);
  assert.equal(store.all().length, 1);
  assert.equal(store.all()[0].status, 'pending');
  assert.equal(rOther.needsReviewCount, 0);

  // Owner (usr-c1) drains queue -> executes and removes
  await processQueueItems(store.all(), async () => { execCalls += 1; }, store, { userId: 'usr-c1', role: 'cashier' });
  assert.equal(execCalls, 1);
  assert.equal(store.all().length, 0);
});
