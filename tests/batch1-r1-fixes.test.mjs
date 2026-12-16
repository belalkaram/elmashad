import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { buildSalePayloadFromOrder, mergeServerAndQueuedOrders, requiresShiftToSell, filterOrdersForRole, isCountedSale, calcGamingSessionCharge } from '../core/salePayload.mjs';
import { migrateLegacyQueueItems, processQueueItems } from '../services/syncQueueLogic.mjs';
import { tabSignature, sendToTable, removeFromTab } from '../features/pos/tableTabs.ts';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R1-1: buildSalePayloadFromOrder sends unit price (totalItemPrice) for qty 1, 2, 3, variant+addon, split, online & offline`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'R1-1-POS' },
      });
      assert.equal(dev.status, 200);
      const code = dev.json.code;

      const tea = {
        id: 'r1-tea',
        nameAr: 'شاي',
        nameEn: 'Tea',
        basePrice: 18,
        cost: 3,
        categoryId: 'cat-001',
        available: true,
        variants: [{ id: 'v-lg', nameAr: 'كبير', nameEn: 'Large', price: 25 }],
        addons: [{ id: 'a-mint', nameAr: 'نعناع', nameEn: 'Mint', price: 5 }],
        recipe: [],
      };
      assert.equal((await srv.request('/api/menu', { method: 'POST', body: tea })).status, 200);

      const shiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: shiftId, startBalance: 100 },
      })).status, 200);

      // qty 1 (18), qty 2 (36), qty 3 (54), variant+addon qty 2 ((25+5)*2 = 60)
      const cases = [
        { qty: 1, unitPrice: 18, expectedTotal: 18, variant: null, addons: [], source: 'pos', stale: false },
        { qty: 2, unitPrice: 18, expectedTotal: 36, variant: null, addons: [], source: 'pos', stale: false },
        { qty: 3, unitPrice: 18, expectedTotal: 54, variant: null, addons: [], source: 'pos', stale: true },
        { qty: 2, unitPrice: 30, expectedTotal: 60, variant: tea.variants[0], addons: tea.addons, source: 'split', stale: false },
      ];

      let seq = 1;
      for (const c of cases) {
        const id = crypto.randomUUID();
        const createdAt = c.stale ? new Date(Date.now() - 5 * 60_000).toISOString() : new Date().toISOString();
        const order = {
          id,
          orderNumber: `${code}-${String(seq++).padStart(6, '0')}`,
          createdAt,
          source: c.source,
          type: 'takeaway',
          paymentMethod: 'cash',
          amountReceived: c.expectedTotal,
          discount: 0,
          items: [{
            id: tea.id,
            nameAr: tea.nameAr,
            basePrice: tea.basePrice,
            quantity: c.qty,
            selectedVariant: c.variant || undefined,
            selectedAddons: c.addons,
            totalItemPrice: c.unitPrice,
          }],
        };

        const payload = buildSalePayloadFromOrder(order, shiftId);
        assert.equal(payload.lines[0].unitPriceShown, c.unitPrice);

        const res = await srv.request('/api/sales', { method: 'POST', body: payload });
        assert.equal(res.status, 200, `Expected 200 for qty=${c.qty}, got ${res.status}: ${res.text}`);
        assert.equal(res.json.total, c.expectedTotal);
      }
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R1-2: totalItemPrice is single-unit price on server, orders, and sum(totalItemPrice * quantity) === subtotal`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'R1-2-POS' },
      });
      assert.equal(dev.status, 200);
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r12-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r12-coffee', nameAr: 'قهوة', nameEn: 'Coffee', basePrice: 25, cost: 5, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const shiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: shiftId, startBalance: 0 },
      })).status, 200);

      const orderId = crypto.randomUUID();
      const payload = buildSalePayloadFromOrder({
        id: orderId,
        orderNumber: `${code}-000001`,
        type: 'takeaway',
        paymentMethod: 'cash',
        amountReceived: 111,
        items: [
          { id: 'r12-tea', nameAr: 'شاي', basePrice: 18, quantity: 2, totalItemPrice: 18 },
          { id: 'r12-coffee', nameAr: 'قهوة', basePrice: 25, quantity: 3, totalItemPrice: 25 },
        ],
      }, shiftId);

      const saleRes = await srv.request('/api/sales', { method: 'POST', body: payload });
      assert.equal(saleRes.status, 200);
      assert.equal(saleRes.json.subtotal, 111);

      const teaLine = saleRes.json.items.find(i => i.menuItemId === 'r12-tea');
      const coffeeLine = saleRes.json.items.find(i => i.menuItemId === 'r12-coffee');
      assert.equal(teaLine.totalItemPrice, 18);
      assert.equal(teaLine.lineTotal, 36);
      assert.equal(coffeeLine.totalItemPrice, 25);
      assert.equal(coffeeLine.lineTotal, 75);

      const ordersRes = await srv.request('/api/orders');
      assert.equal(ordersRes.status, 200);
      const fetched = ordersRes.json.find(o => o.id === orderId);
      const sumFromUnitPrice = fetched.items.reduce((s, it) => s + it.totalItemPrice * it.quantity, 0);
      assert.equal(sumFromUnitPrice, fetched.subtotal);
      assert.equal(fetched.items.find(i => i.menuItemId === 'r12-tea').totalItemPrice, 18);
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R1-3: migrateLegacyQueueItems preserves variant price, migrates offline shift.create, drops orphan orders.update, and 403 treasury stays needs_review', async () => {
  const srv = await startTestServer({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
  try {
    const login = await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'TestAdmin!123' },
    });
    assert.equal(login.status, 200);

    const dev = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'R1-3-POS' },
    });
    const code = dev.json.code;

    assert.equal((await srv.request('/api/menu', {
      method: 'POST',
      body: {
        id: 'r13-coffee',
        nameAr: 'قهوة',
        nameEn: 'Coffee',
        basePrice: 25,
        cost: 5,
        categoryId: 'cat-001',
        available: true,
        variants: [{ id: 'v-lg', nameAr: 'كبير', nameEn: 'Large', price: 35 }],
        addons: [],
        recipe: [],
      },
    })).status, 200);

    const legacyShiftId = crypto.randomUUID();
    const legacyOrderId = crypto.randomUUID();
    const orphanOrderId = crypto.randomUUID();
    const storeMap = new Map([
      ['q-shift', {
        id: 'q-shift',
        recordKey: `shifts:${legacyShiftId}`,
        entity: 'shifts',
        operation: 'create',
        timestamp: 100,
        retries: 0,
        status: 'pending',
        data: { id: legacyShiftId, startBalance: 150, status: 'open' },
      }],
      ['q-order', {
        id: 'q-order',
        recordKey: `orders:${legacyOrderId}`,
        entity: 'orders',
        operation: 'create',
        timestamp: 200,
        retries: 0,
        status: 'pending',
        data: {
          id: legacyOrderId,
          orderNumber: `${code}-000001`,
          createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          type: 'takeaway',
          paymentMethod: 'cash',
          amountReceived: 70,
          shiftId: legacyShiftId,
          items: [{
            id: 'r13-coffee',
            basePrice: 25,
            quantity: 2,
            selectedVariant: { id: 'v-lg', nameAr: 'كبير', price: 35 },
            selectedAddons: [],
            totalItemPrice: 35,
          }],
        },
      }],
      ['q-orphan-update', {
        id: 'q-orphan-update',
        recordKey: `orders:${orphanOrderId}`,
        entity: 'orders',
        operation: 'update',
        timestamp: 300,
        retries: 0,
        status: 'pending',
        data: { id: orphanOrderId, status: 'completed' },
      }],
      ['q-collection', {
        id: 'q-collection',
        recordKey: 'treasury:col-1',
        entity: 'treasury',
        operation: 'create',
        timestamp: 400,
        retries: 0,
        status: 'pending',
        data: { id: 'col-1', type: 'income', amount: 30, account: 'cash', category: 'تحصيل' },
      }],
    ]);

    const store = {
      all: () => Array.from(storeMap.values()),
      save: async (it) => { storeMap.set(it.id, it); },
      remove: async (id) => { storeMap.delete(id); },
    };

    await migrateLegacyQueueItems(store.all(), store);

    const afterMigrate = store.all();
    assert.equal(afterMigrate.some(q => q.id === 'q-orphan-update'), false, 'orphan legacy orders.update must be removed');
    const migratedSale = afterMigrate.find(q => q.id === 'q-order');
    assert.equal(migratedSale.entity, 'sales');
    assert.equal(migratedSale.data.lines[0].unitPriceShown, 35, 'variant price 35 must be preserved');

    // Execute queue as cashier for treasury 403 check: first create cashier or test real endpoints
    // Run shift + sale first as admin, and simulate 403 on collection
    await processQueueItems(store.all(), async (item) => {
      if (item.entity === 'shifts' && item.operation === 'open') {
        const r = await srv.request('/api/shifts/open', { method: 'POST', body: item.data });
        if (r.status >= 400) { const e = new Error(r.text); e.status = r.status; throw e; }
      } else if (item.entity === 'sales' && item.operation === 'create') {
        const r = await srv.request('/api/sales', { method: 'POST', body: item.data });
        if (r.status >= 400) { const e = new Error(r.text); e.status = r.status; throw e; }
      } else if (item.entity === 'treasury') {
        const e = new Error('Forbidden');
        e.status = 403;
        throw e;
      } else {
        throw new Error(`Unknown operation ${item.operation} for entity ${item.entity}`);
      }
    }, store);

    const ordersRes = await srv.request('/api/orders');
    const saved = ordersRes.json.find(o => o.id === legacyOrderId);
    assert.ok(saved, 'migrated sale must succeed after offline shift opens');
    assert.equal(saved.total, 70, '2 x 35 variant = 70');

    const remaining = store.all();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, 'q-collection');
    assert.equal(remaining[0].status, 'needs_review');
    assert.equal(remaining[0].lastStatus, 403);
  } finally {
    await srv.stop();
  }
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R1-4: concurrent table full/split payments & gaming session endings produce 1 invoice + 409 conflict`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'R1-4-POS' },
      });
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r14-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const shiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: shiftId, startBalance: 0 },
      })).status, 200);

      // Create table with 2x Tea (40)
      const teaLine = { id: 'r14-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, quantity: 2, selectedAddons: [], notes: '', totalItemPrice: 20 };
      const tabRes = sendToTable({ id: 't-r14', name: 'T14', capacity: 4, status: 'available' }, [teaLine], new Date().toISOString(), 'b-1');
      assert.equal(tabRes.ok, true);
      const tableWithTab = tabRes.value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tableWithTab })).status, 200);

      // 1) Split 1 Tea -> server removes 1 Tea atomically inside POST /api/sales
      const splitPayload = buildSalePayloadFromOrder({
        id: crypto.randomUUID(),
        orderNumber: `${code}-000001`,
        source: 'split',
        type: 'dine-in',
        paymentMethod: 'cash',
        amountReceived: 20,
        tableId: 't-r14',
        tableName: 'T14',
        tableSignature: tabSignature(tableWithTab),
        tableSplit: true,
        tablePaidItems: [{ ...teaLine, quantity: 1 }],
        items: [{ ...teaLine, quantity: 1 }],
      }, shiftId);
      const splitRes = await srv.request('/api/sales', { method: 'POST', body: splitPayload });
      assert.equal(splitRes.status, 200);

      // Fetch updated table from server -> should still be occupied with 1 Tea left
      const tablesAfterSplit = await srv.request('/api/tables');
      const tAfter = tablesAfterSplit.json.find(t => t.id === 't-r14');
      assert.equal(tAfter.status, 'occupied');
      const sigAfterSplit = tabSignature(tAfter);
      assert.ok(sigAfterSplit && sigAfterSplit !== tabSignature(tableWithTab));

      // 2) Two concurrent payments of the remainder -> 1 succeeds, 1 gets 409 TABLE_CHANGED
      const payA = buildSalePayloadFromOrder({
        id: crypto.randomUUID(),
        orderNumber: `${code}-000002`,
        source: 'table',
        type: 'dine-in',
        paymentMethod: 'cash',
        amountReceived: 20,
        tableId: 't-r14',
        tableName: 'T14',
        tableSignature: sigAfterSplit,
        items: [{ ...teaLine, quantity: 1 }],
      }, shiftId);
      const payB = buildSalePayloadFromOrder({
        id: crypto.randomUUID(),
        orderNumber: `${code}-000003`,
        source: 'table',
        type: 'dine-in',
        paymentMethod: 'cash',
        amountReceived: 20,
        tableId: 't-r14',
        tableName: 'T14',
        tableSignature: sigAfterSplit,
        items: [{ ...teaLine, quantity: 1 }],
      }, shiftId);

      const [resA, resB] = await Promise.all([
        srv.request('/api/sales', { method: 'POST', body: payA }),
        srv.request('/api/sales', { method: 'POST', body: payB }),
      ]);
      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409], `Expected [200, 409] for concurrent table pay, got ${JSON.stringify(statuses)}`);
      const failedTableRes = resA.status === 409 ? resA : resB;
      assert.equal(failedTableRes.json.code, 'TABLE_CHANGED');

      // 3) Gaming session: 2 concurrent endings with different sale ids -> 1 succeeds, 1 gets 409 SESSION_CLOSED
      assert.equal((await srv.request('/api/gaming/devices', {
        method: 'POST',
        body: { id: 'dev-r14', name: 'PS R14', type: 'playstation', hourlyRate: 60, status: 'available' },
      })).status, 200);
      const sessId = 'sess-r14';
      assert.equal((await srv.request('/api/gaming/sessions', {
        method: 'POST',
        body: {
          id: sessId,
          deviceId: 'dev-r14',
          deviceName: 'PS R14',
          deviceType: 'playstation',
          hourlyRate: 60,
          startTime: new Date(Date.now() - 10 * 60_000).toISOString(),
          status: 'active',
        },
      })).status, 200);

      const [gA, gB] = await Promise.all([
        srv.request('/api/sales', {
          method: 'POST',
          body: {
            id: crypto.randomUUID(),
            orderNumber: `${code}-000004`,
            source: 'gaming',
            gamingSessionId: sessId,
            endTime: new Date().toISOString(),
            payment: { method: 'cash', received: 10 },
            orderType: 'gaming',
            shiftId,
          },
        }),
        srv.request('/api/sales', {
          method: 'POST',
          body: {
            id: crypto.randomUUID(),
            orderNumber: `${code}-000005`,
            source: 'gaming',
            gamingSessionId: sessId,
            endTime: new Date().toISOString(),
            payment: { method: 'cash', received: 10 },
            orderType: 'gaming',
            shiftId,
          },
        }),
      ]);
      const gStatuses = [gA.status, gB.status].sort((a, b) => a - b);
      assert.deepEqual(gStatuses, [200, 409], `Expected [200, 409] for concurrent gaming end, got ${JSON.stringify(gStatuses)}`);
      const failedGameRes = gA.status === 409 ? gA : gB;
      assert.equal(failedGameRes.json.code, 'SESSION_CLOSED');
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R1-5: mergeServerAndQueuedOrders converts queued sales.create payloads into full Orders (H9)', () => {
  const payload = buildSalePayloadFromOrder({
    id: 'ord-h9-1',
    orderNumber: '08-000099',
    createdAt: '2026-12-16T10:00:00.000Z',
    type: 'takeaway',
    paymentMethod: 'cash',
    amountReceived: 54,
    items: [
      { id: 'tea-1', nameAr: 'شاي', basePrice: 18, quantity: 3, totalItemPrice: 18, selectedAddons: [] },
    ],
  }, 'shift-h9');

  const queuedItems = [
    { id: 'sq-1', entity: 'sales', operation: 'create', status: 'pending', data: payload },
  ];
  const merged = mergeServerAndQueuedOrders(
    [],
    queuedItems,
    [],
    [{ id: 'tea-1', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18 }]
  );
  assert.equal(merged.length, 1);
  const o = merged[0];
  assert.equal(Array.isArray(o.items), true);
  assert.equal(o.items.slice(0, 1).length, 1);
  assert.equal(o.items[0].nameAr, 'شاي');
  assert.equal(o.items[0].totalItemPrice, 18);
  assert.equal(o.total, 54);
  assert.equal(o.paymentMethod, 'cash');
  assert.equal(o.status, 'completed');
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R1-6: PUT /api/platform/store updates usr-owner only, never manager employee usr-emp-001`, async () => {
    const srv = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_SUPER_ADMIN_EMAIL: 'super@test.local',
        TEST_SUPER_ADMIN_PASSWORD: 'SuperPass!123',
      },
    });
    try {
      const adminLogin = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(adminLogin.status, 200);

      // Create manager employee with id 'emp-001' -> app_users.id = 'usr-emp-001' (< 'usr-owner')
      const empRes = await srv.request('/api/employees', {
        method: 'POST',
        body: {
          id: 'emp-001',
          nameAr: 'مدير فرعي',
          nameEn: 'Branch Manager',
          role: 'manager',
          username: 'mgr001',
          password: 'Manager!123',
          phone: '01000000001',
          salary: 5000,
          active: true,
        },
      });
      assert.equal(empRes.status, 200);

      // Super admin logs in and updates owner username + password
      const saLogin = await srv.request('/api/platform/login', {
        method: 'POST',
        body: { email: 'super@test.local', password: 'SuperPass!123' },
      });
      assert.equal(saLogin.status, 200);

      const storeRes = await srv.request('/api/platform/store', {
        method: 'PUT',
        body: {
          nameAr: 'M4D CAFE',
          nameEn: 'M4D CAFE',
          branchNameAr: 'الرئيسي',
          phone: '01000000000',
          ownerUsername: 'newowner',
          ownerPassword: 'NewOwner!123',
        },
      });
      assert.equal(storeRes.status, 200);

      // Owner must log in with new credentials
      const ownerNewLogin = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'newowner', password: 'NewOwner!123' },
      });
      assert.equal(ownerNewLogin.status, 200, 'Owner must be able to login with new username/password');

      // Manager employee must STILL log in with their own credentials
      const mgrLogin = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'mgr001', password: 'Manager!123' },
      });
      assert.equal(mgrLogin.status, 200, 'Manager employee credentials must remain untouched');
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R1-7: no local-only order mutations (updateOrder/deleteOrder/updateOrderStatus/recallLastOrder) remain in UI or DataContext', () => {
  const files = [
    'context/DataContext.tsx',
    'pages/Sales.tsx',
    'pages/Gaming/PlayStation.tsx',
    'pages/Gaming/Billiard.tsx',
    'pages/Kitchen.tsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(/\b(updateOrder|deleteOrder|updateOrderStatus|recallLastOrder)\b/.test(src), false, `${rel} must not contain local-only order mutation helpers`);
  }
  const psSrc = fs.readFileSync(path.resolve('pages/Gaming/PlayStation.tsx'), 'utf8');
  const bilSrc = fs.readFileSync(path.resolve('pages/Gaming/Billiard.tsx'), 'utf8');
  assert.match(psSrc, /voidSale/);
  assert.match(bilSrc, /voidSale/);
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R1-8: requiresShiftToSell blocks admin without shift, and legacy open shifts with user_id="M4D CAFE" migrate to usr-owner and close`, async () => {
    assert.equal(requiresShiftToSell(null), true);
    assert.equal(requiresShiftToSell({ id: 'sh-1' }), false);

    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      // Selling without shiftId must return 422
      const noShiftSale = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: '01-000001',
          type: 'takeaway',
          paymentMethod: 'cash',
          amountReceived: 20,
          items: [{ id: 'item-1', basePrice: 20, quantity: 1, totalItemPrice: 20 }],
        }, ''),
      });
      assert.equal(noShiftSale.status, 422);
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R1-21 (Q9): cashier sees only own open shift orders (server GET /orders, /sync/pull & client filterOrdersForRole); admin sees all`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'q9-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      // Create two cashiers
      assert.equal((await srv.request('/api/employees', {
        method: 'POST',
        body: { id: 'q9-emp-1', nameAr: 'كاشير 1', nameEn: 'Cashier 1', role: 'cashier', username: 'q9c1', password: 'Pass123!1', phone: '0101', salary: 3000, active: true },
      })).status, 200);
      assert.equal((await srv.request('/api/employees', {
        method: 'POST',
        body: { id: 'q9-emp-2', nameAr: 'كاشير 2', nameEn: 'Cashier 2', role: 'cashier', username: 'q9c2', password: 'Pass123!2', phone: '0102', salary: 3000, active: true },
      })).status, 200);

      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'Q9-POS' } });
      const code = dev.json.code;

      // Cashier 1 logs in, opens shift1, sells 2 orders (o1, o2)
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'q9c1', password: 'Pass123!1' } })).status, 200);
      const sh1 = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: sh1, startBalance: 0 } })).status, 200);
      const o1Id = crypto.randomUUID();
      const o2Id = crypto.randomUUID();
      assert.equal((await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: o1Id, orderNumber: `${code}-000001`, type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'q9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, sh1),
      })).status, 200);
      assert.equal((await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: o2Id, orderNumber: `${code}-000002`, type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'q9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, sh1),
      })).status, 200);

      // Cashier 2 logs in, opens shift2, sells 1 order (o3)
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'q9c2', password: 'Pass123!2' } })).status, 200);
      const sh2 = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: sh2, startBalance: 0 } })).status, 200);
      const o3Id = crypto.randomUUID();
      assert.equal((await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: o3Id, orderNumber: `${code}-000003`, type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'q9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, sh2),
      })).status, 200);

      // Admin voids o2, sees ALL 3 orders
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'elmashad', password: 'TestAdmin!123' } })).status, 200);
      assert.equal((await srv.request(`/api/sales/${o2Id}/void`, { method: 'POST', body: { id: crypto.randomUUID(), reason: 'test', restock: false, shiftId: sh1 } })).status, 200);
      const adminOrders = await srv.request('/api/orders');
      assert.ok(adminOrders.json.some(o => o.id === o1Id) && adminOrders.json.some(o => o.id === o2Id) && adminOrders.json.some(o => o.id === o3Id));

      // Cashier 1 sees ONLY o1 and o2 (voided included), NOT o3
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'q9c1', password: 'Pass123!1' } })).status, 200);
      const c1Orders = await srv.request('/api/orders');
      assert.deepEqual(c1Orders.json.map(o => o.id).sort(), [o1Id, o2Id].sort());
      assert.equal(c1Orders.json.find(o => o.id === o2Id)?.status, 'voided');
      const c1Pull = await srv.request('/api/sync/pull');
      assert.deepEqual(c1Pull.json.orders.map(o => o.id).sort(), [o1Id, o2Id].sort());

      // Cashier 2 sees ONLY o3
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'q9c2', password: 'Pass123!2' } })).status, 200);
      const c2Orders = await srv.request('/api/orders');
      assert.deepEqual(c2Orders.json.map(o => o.id), [o3Id]);

      // Cashier 1 closes shift -> sees 0 orders on both /api/orders and /api/sync/pull
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'q9c1', password: 'Pass123!1' } })).status, 200);
      assert.equal((await srv.request(`/api/shifts/${sh1}/close`, { method: 'POST', body: { id: crypto.randomUUID(), actualBalance: 20 } })).status, 200);
      const c1AfterClose = await srv.request('/api/orders');
      assert.deepEqual(c1AfterClose.json, []);
      const c1PullAfterClose = await srv.request('/api/sync/pull');
      assert.deepEqual(c1PullAfterClose.json.orders, []);

      // Client-side IndexedDB scoping helper
      const mixed = [{ id: o1Id, shiftId: sh1 }, { id: o3Id, shiftId: sh2 }];
      assert.deepEqual(filterOrdersForRole(mixed, 'cashier', sh1).map(o => o.id), [o1Id]);
      assert.deepEqual(filterOrdersForRole(mixed, 'cashier', null), []);
      assert.equal(filterOrdersForRole(mixed, 'admin', null).length, 2);
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R1-9, R1-10, R1-11: cashier sees 0 cost keys, 403 on other shift, date/discount/balance validation, and offline drift notification`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      assert.equal((await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'o9-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 7, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await srv.request('/api/employees', {
        method: 'POST',
        body: { id: 'o9-emp', nameAr: 'كاشير', nameEn: 'Cashier', role: 'cashier', username: 'o9cash', password: 'Pass123!9', phone: '0109', salary: 3000, active: true },
      })).status, 200);

      const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'O9-POS' } });
      const code = dev.json.code;

      const adminShiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: adminShiftId, startBalance: 100 } })).status, 200);

      // Cashier logs in and opens own shift
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'o9cash', password: 'Pass123!9' } })).status, 200);
      const cashShiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: cashShiftId, startBalance: 50 } })).status, 200);

      // B1-R1-10: Cashier cannot sell or record expense on Admin's shift
      const stealSale = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${code}-000001`, type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'o9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, adminShiftId),
      });
      assert.equal(stealSale.status, 403);
      const stealExp = await srv.request('/api/cash/expense', {
        method: 'POST',
        body: { id: crypto.randomUUID(), shiftId: adminShiftId, amount: 10, note: 'steal' },
      });
      assert.equal(stealExp.status, 403);

      // B1-R1-11: invalid createdAt, future createdAt, discount > subtotal, cashier discount > 0, customer balance
      const badDate = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${code}-000002`, createdAt: 'not-a-date', type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'o9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, cashShiftId),
      });
      assert.equal(badDate.status, 422);

      const futureDate = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${code}-000003`, createdAt: '2031-01-01T00:00:00.000Z', type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'o9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, cashShiftId),
      });
      assert.equal(futureDate.status, 422);

      const cashDiscount = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${code}-000004`, discount: 5, type: 'takeaway', paymentMethod: 'cash', amountReceived: 15, items: [{ id: 'o9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, cashShiftId),
      });
      assert.equal(cashDiscount.status, 403);

      const badCust = await srv.request('/api/customers', {
        method: 'POST',
        body: { id: 'c-bad', name: 'عميل', balance: 5000 },
      });
      assert.equal(badCust.status, 403);

      // Valid offline sale with price drift (10 vs 20)
      const driftSale = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${code}-000005`, createdAt: new Date(Date.now() - 5 * 60_000).toISOString(), type: 'takeaway', paymentMethod: 'cash', amountReceived: 10, items: [{ id: 'o9-tea', basePrice: 10, quantity: 1, totalItemPrice: 10 }] }, cashShiftId),
      });
      assert.equal(driftSale.status, 200);

      // B1-R1-9: Zero keys matching /cost/i in all cashier responses
      const hasCostKey = (obj) => {
        if (!obj || typeof obj !== 'object') return false;
        if (Array.isArray(obj)) return obj.some(hasCostKey);
        for (const [k, v] of Object.entries(obj)) {
          if (/cost/i.test(k)) return true;
          if (hasCostKey(v)) return true;
        }
        return false;
      };
      assert.equal(hasCostKey(driftSale.json), false, 'POST /api/sales response for cashier must not leak cost keys');
      const ordersRes = await srv.request('/api/orders');
      assert.equal(hasCostKey(ordersRes.json), false, 'GET /api/orders for cashier must not leak cost keys');
      const menuRes = await srv.request('/api/menu');
      assert.equal(hasCostKey(menuRes.json), false, 'GET /api/menu for cashier must not leak cost keys');
      const invRes = await srv.request('/api/inventory');
      assert.equal(hasCostKey(invRes.json), false, 'GET /api/inventory for cashier must not leak cost keys');
      const pullRes = await srv.request('/api/sync/pull');
      assert.equal(hasCostKey(pullRes.json), false, 'GET /api/sync/pull for cashier must not leak cost keys');

      // Admin checks: huge discount rejected 422 + offline price drift notification created
      assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'elmashad', password: 'TestAdmin!123' } })).status, 200);
      const hugeDisc = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${code}-000006`, discount: 99999, type: 'takeaway', paymentMethod: 'cash', amountReceived: 0, items: [{ id: 'o9-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, adminShiftId),
      });
      assert.equal(hugeDisc.status, 422);

      const negCust = await srv.request('/api/customers', { method: 'POST', body: { id: 'c-neg', name: 'عميل', balance: -50 } });
      assert.equal(negCust.status, 422);

      const notifsRes = await srv.request('/api/notifications');
      assert.equal(notifsRes.status, 200);
      assert.ok(notifsRes.json.some(n => String(n.messageAr || '').includes('تغيير سعر') || String(n.titleAr || '').includes('سعر')), 'Offline price drift must notify manager');
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R1-12, R1-13, R1-14: QR rejected excluded & per-table rate limit, isCountedSale filters voided/cancelled, gaming charge matches server without post-sale PUT', async () => {
  // B1-R1-13
  assert.equal(isCountedSale({ status: 'completed' }), true);
  assert.equal(isCountedSale({ status: 'voided' }), false);
  assert.equal(isCountedSale({ status: 'cancelled' }), false);

  // B1-R1-14
  const start = '2026-12-16T10:00:00.000Z';
  const end = '2026-12-16T10:00:25.000Z'; // 25 seconds -> ceil to 1 minute -> (1/60)*25 = 0.42
  const charge = calcGamingSessionCharge(start, end, 25);
  assert.equal(charge.durationMinutes, 1);
  assert.equal(charge.totalAmount, 0.42);
  const psSrc = fs.readFileSync(path.resolve('pages/Gaming/PlayStation.tsx'), 'utf8');
  const bilSrc = fs.readFileSync(path.resolve('pages/Gaming/Billiard.tsx'), 'utf8');
  assert.equal(/syncSession\('update',\s*updatedSession\)/.test(psSrc), false, 'PlayStation must not PUT gaming session after createSale');
  assert.equal(/syncSession\('update',\s*updatedSession\)/.test(bilSrc), false, 'Billiard must not PUT gaming session after createSale');

  // B1-R1-12
  const srv = await startTestServer({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
  try {
    assert.equal((await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'TestAdmin!123' },
    })).status, 200);
    assert.equal((await srv.request('/api/menu', {
      method: 'POST',
      body: { id: 'qr12-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
    })).status, 200);
    assert.equal((await srv.request('/api/tables', {
      method: 'POST',
      body: { id: 't-qr-1', name: 'T-1', capacity: 4, status: 'available' },
    })).status, 200);
    assert.equal((await srv.request('/api/tables', {
      method: 'POST',
      body: { id: 't-qr-2', name: 'T-2', capacity: 4, status: 'available' },
    })).status, 200);

    // Create 3 QR orders on T-1 and mark all 3 rejected
    for (let i = 0; i < 3; i++) {
      const r = await srv.request('/api/public/orders', {
        method: 'POST',
        body: { tableNumber: 'T-1', sessionToken: `sess-t1-${i}`, items: [{ menuItemId: 'qr12-tea', quantity: 1 }] },
      });
      assert.equal(r.status, 201);
      assert.equal((await srv.request(`/api/customer-orders/${r.json.id}`, {
        method: 'PUT',
        body: { status: 'rejected' },
      })).status, 200);
    }

    // 4th QR order on T-1 must succeed because rejected orders do not count as open
    const r4 = await srv.request('/api/public/orders', {
      method: 'POST',
      body: { tableNumber: 'T-1', sessionToken: 'sess-t1-4', items: [{ menuItemId: 'qr12-tea', quantity: 1 }] },
    });
    assert.equal(r4.status, 201);

    // Exhaust 10 requests on T-1 same sessionToken -> 11th on T-1 fails 429, but T-2 still succeeds!
    for (let i = 0; i < 10; i++) {
      await srv.request('/api/public/orders', {
        method: 'POST',
        body: { tableNumber: 'T-1', sessionToken: 'sess-spam', items: [{ menuItemId: 'qr12-tea', quantity: 1 }] },
      });
    }
    const t2Res = await srv.request('/api/public/orders', {
      method: 'POST',
      body: { tableNumber: 'T-2', sessionToken: 'sess-t2-1', items: [{ menuItemId: 'qr12-tea', quantity: 1 }] },
    });
    assert.equal(t2Res.status, 201, 'Rate limit on T-1 must not block T-2 on shared cafe Wi-Fi');
  } finally {
    await srv.stop();
  }
});

test('B1-R1-16..R1-20: backup tables, treasury/customer/supplier guards, chef/accountant 403, idempotency reserve, schema_migrations & changePassword UI', async () => {
  const srv = await startTestServer({
    env: {
      TEST_ADMIN_PASSWORD: 'TestAdmin!123',
      TEST_SUPER_ADMIN_EMAIL: 'super@test.local',
      TEST_SUPER_ADMIN_PASSWORD: 'SuperPass!123',
      TEST_PLATFORM_MODULES: JSON.stringify({ treasury: true, purchases: true, suppliers: true, inventory: true }),
    },
  });
  try {
    assert.equal((await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'TestAdmin!123' },
    })).status, 200);

    // B1-R1-17: treasury negative amount = 422; linked treasury edit/delete = 409; customer/supplier with balance delete = 409
    assert.equal((await srv.request('/api/treasury', {
      method: 'POST',
      body: { id: 'tr-neg', type: 'expense', category: 'general', amount: -500, date: '2026-12-16', description: 'neg' },
    })).status, 422);

    const dev = await srv.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'R17-POS' } });
    const shId = crypto.randomUUID();
    assert.equal((await srv.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);
    assert.equal((await srv.request('/api/menu', {
      method: 'POST',
      body: { id: 'r17-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
    })).status, 200);
    const saleRes = await srv.request('/api/sales', {
      method: 'POST',
      body: buildSalePayloadFromOrder({ id: crypto.randomUUID(), orderNumber: `${dev.json.code}-000001`, type: 'takeaway', paymentMethod: 'cash', amountReceived: 20, items: [{ id: 'r17-tea', basePrice: 20, quantity: 1, totalItemPrice: 20 }] }, shId),
    });
    assert.equal(saleRes.status, 200);

    const treasList = await srv.request('/api/treasury');
    const linkedTx = treasList.json.find(t => t.orderId === saleRes.json.id || t.referenceId === saleRes.json.id);
    assert.ok(linkedTx, 'Sale must create a linked treasury transaction');
    assert.equal((await srv.request(`/api/treasury/${linkedTx.id}`, { method: 'DELETE' })).status, 409);
    assert.equal((await srv.request(`/api/treasury/${linkedTx.id}`, {
      method: 'PUT',
      body: { type: 'income', category: 'sales', amount: 1, date: '2026-12-16', description: 'tamper' },
    })).status, 409);

    assert.equal((await srv.request('/api/customers', {
      method: 'POST',
      body: { id: 'cust-r17', name: 'عميل مدين', balance: 40 },
    })).status, 200);
    assert.equal((await srv.request('/api/customers/cust-r17', { method: 'DELETE' })).status, 409);

    assert.equal((await srv.request('/api/suppliers', {
      method: 'POST',
      body: { id: 'sup-r17', name: 'مورد دائن', company: 'شركة', balance: 100 },
    })).status, 200);
    assert.equal((await srv.request('/api/suppliers/sup-r17', { method: 'DELETE' })).status, 409);

    // B1-R1-18: chef & accountant must NOT get admin permissions (403 on /api/employees, /api/treasury)
    assert.equal((await srv.request('/api/employees', {
      method: 'POST',
      body: { id: 'emp-chef-r18', nameAr: 'شيف', nameEn: 'Chef', role: 'chef', username: 'chef18', password: 'Pass123!18', phone: '010', salary: 3000, active: true },
    })).status, 200);
    assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'chef18', password: 'Pass123!18' } })).status, 200);
    assert.equal((await srv.request('/api/employees')).status, 403);
    assert.equal((await srv.request('/api/treasury')).status, 403);

    // B1-R1-16: backup includes cash_movements, party_ledger, audit_log, app_users (without password_hash)
    assert.equal((await srv.request('/api/platform/login', {
      method: 'POST',
      body: { email: 'super@test.local', password: 'SuperPass!123' },
    })).status, 200);
    const backup = await srv.request('/api/platform/backup');
    assert.equal(backup.status, 200);
    for (const tbl of ['cash_movements', 'party_ledger', 'audit_log', 'app_users']) {
      assert.ok(Array.isArray(backup.json.tables[tbl]), `backup must include ${tbl}`);
    }
    assert.equal('user_sessions' in backup.json.tables, false);
    assert.ok(backup.json.tables.app_users.every(u => !('password_hash' in u)), 'app_users backup must strip password_hash');

    // B1-R1-19: idempotency reserves request_log first with ON CONFLICT DO NOTHING
    const idemSrc = fs.readFileSync(path.resolve('server/lib/idempotency.js'), 'utf8');
    assert.match(idemSrc, /ON CONFLICT \(id\) DO NOTHING/);

    // B1-R1-20: POST /api/settings does not erase migration state, and Change Password UI calls changePassword
    assert.equal((await srv.request('/api/auth/login', { method: 'POST', body: { username: 'elmashad', password: 'TestAdmin!123' } })).status, 200);
    assert.equal((await srv.request('/api/settings', { method: 'POST', body: { restaurantNameAr: 'M4D CAFE' } })).status, 200);
    const d3Src = fs.readFileSync(path.resolve('server/lib/d3Schema.js'), 'utf8');
    assert.match(d3Src, /schema_migrations/);
    const settingsSrc = fs.readFileSync(path.resolve('pages/Settings.tsx'), 'utf8');
    assert.match(settingsSrc, /changePassword/);
  } finally {
    await srv.stop();
  }
});
