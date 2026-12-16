import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startTestServer } from '../helpers/server.mjs';
import { startPgTestServer } from '../helpers/pg.mjs';
import { DatabaseSync } from 'node:sqlite';
import { processQueueItems } from '../../services/syncQueueLogic.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] Batch 1 Acceptance — Money scenario (210, 10, 50, 40, 120) & idempotency`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200, `login failed: ${login.text}`);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'ACC-POS' },
      });
      assert.equal(dev.status, 200);
      const code = dev.json.code;

      const item100 = { id: 'acc-m-100', nameAr: 'صنف 100', nameEn: 'Item 100', basePrice: 100, cost: 0, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] };
      const item50 = { id: 'acc-m-50', nameAr: 'صنف 50', nameEn: 'Item 50', basePrice: 50, cost: 0, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] };
      const item70 = { id: 'acc-m-70', nameAr: 'صنف 70', nameEn: 'Item 70', basePrice: 70, cost: 0, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] };
      for (const it of [item100, item50, item70]) {
        const r = await srv.request('/api/menu', { method: 'POST', body: it });
        assert.equal(r.status, 200);
      }
      const custRes = await srv.request('/api/customers', {
        method: 'POST',
        body: { id: 'acc-cust-1', name: 'عميل قبول', phone: '01000000001', balance: 0 },
      });
      assert.equal(custRes.status, 200);

      const baseSummary = await srv.request('/api/treasury/summary');
      assert.equal(baseSummary.status, 200);
      const baseCash = baseSummary.json.cashBalance;
      const baseInstapay = baseSummary.json.instapayBalance;

      // Open shift with float 200
      const shiftRes = await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: crypto.randomUUID(), startBalance: 200 },
      });
      assert.equal(shiftRes.status, 200);
      const shiftId = shiftRes.json.id;

      // Sale 1: Cash 100 (+ idempotent replay)
      const saleCashId = crypto.randomUUID();
      const saleCashPayload = {
        id: saleCashId,
        orderNumber: `${code}-000001`,
        createdAt: new Date().toISOString(),
        source: 'pos',
        lines: [{ menuItemId: 'acc-m-100', quantity: 1, unitPriceShown: 100 }],
        payment: { method: 'cash', received: 100 },
        orderType: 'takeaway',
        shiftId,
      };
      const s1 = await srv.request('/api/sales', { method: 'POST', body: saleCashPayload });
      assert.equal(s1.status, 200);
      const s1Replay = await srv.request('/api/sales', { method: 'POST', body: saleCashPayload });
      assert.equal(s1Replay.status, 200);

      // Sale 2: InstaPay 50
      const s2 = await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-000002`,
          createdAt: new Date().toISOString(),
          source: 'pos',
          lines: [{ menuItemId: 'acc-m-50', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'instapay', received: 50 },
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(s2.status, 200);

      // Sale 3: Credit 70
      const s3 = await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-000003`,
          createdAt: new Date().toISOString(),
          source: 'pos',
          lines: [{ menuItemId: 'acc-m-70', quantity: 1, unitPriceShown: 70 }],
          payment: { method: 'credit' },
          customerId: 'acc-cust-1',
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(s3.status, 200);

      // Collect 30 cash (+ replay)
      const collectPayload = { id: crypto.randomUUID(), amount: 30, paymentMethod: 'cash', shiftId, note: 'تحصيل' };
      const col = await srv.request('/api/customers/acc-cust-1/collect', { method: 'POST', body: collectPayload });
      assert.equal(col.status, 200);
      const colReplay = await srv.request('/api/customers/acc-cust-1/collect', { method: 'POST', body: collectPayload });
      assert.equal(colReplay.status, 200);

      // Cash expense 20
      const exp = await srv.request('/api/cash/expense', {
        method: 'POST',
        body: { id: crypto.randomUUID(), shiftId, amount: 20, note: 'مصروف قبول' },
      });
      assert.equal(exp.status, 200);

      // Void the 100 cash sale (+ replay)
      const voidPayload = { id: crypto.randomUUID(), reason: 'مرتجع قبول', restock: false, shiftId };
      const vd = await srv.request(`/api/sales/${saleCashId}/void`, { method: 'POST', body: voidPayload });
      assert.equal(vd.status, 200);
      const vdReplay = await srv.request(`/api/sales/${saleCashId}/void`, { method: 'POST', body: voidPayload });
      assert.equal(vdReplay.status, 200);

      // Close shift with blind count 210
      const closeRes = await srv.request(`/api/shifts/${shiftId}/close`, {
        method: 'POST',
        body: { id: crypto.randomUUID(), actualBalance: 210 },
      });
      assert.equal(closeRes.status, 200);
      assert.equal(closeRes.json.expectedBalance, 210);
      assert.equal(closeRes.json.variance, 0);
      assert.equal(closeRes.json.netSales, 120);

      const afterSummary = await srv.request('/api/treasury/summary');
      assert.equal(afterSummary.status, 200);
      assert.equal(Math.round((afterSummary.json.cashBalance - baseCash) * 100) / 100, 10);
      assert.equal(Math.round((afterSummary.json.instapayBalance - baseInstapay) * 100) / 100, 50);

      const custs = await srv.request('/api/customers');
      assert.equal(custs.json.find(c => c.id === 'acc-cust-1').balance, 40);
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] Batch 1 Acceptance — Inventory scenario (820, 856, 1356, 996, cost 0.6106)`, async () => {
    const srv = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_PLATFORM_MODULES: JSON.stringify({ purchases: true, inventory: true, suppliers: true }),
      },
    });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'INV-POS' },
      });
      assert.equal(dev.status, 200);
      const code = dev.json.code;

      const whRes = await srv.request('/api/warehouses', {
        method: 'POST',
        body: { id: 'wh-acc', name: 'مخزن القبول', location: 'Main' },
      });
      assert.equal(whRes.status, 200);

      const setRes = await srv.request('/api/settings', {
        method: 'POST',
        body: { salesWarehouseId: 'wh-acc' },
      });
      assert.equal(setRes.status, 200);

      const invRes = await srv.request('/api/inventory', {
        method: 'POST',
        body: {
          id: 'inv-beans',
          nameAr: 'بن قبول',
          nameEn: 'Acceptance Beans',
          unit: 'g',
          minLevel: 100,
          costPerUnit: 0.5,
          warehouseQuantities: { 'wh-acc': 1000 },
        },
      });
      assert.equal(invRes.status, 200);

      const coffeeRes = await srv.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'menu-acc-coffee',
          nameAr: 'قهوة قبول',
          nameEn: 'Acceptance Coffee',
          basePrice: 25,
          cost: 9,
          categoryId: 'cat-001',
          available: true,
          variants: [],
          addons: [],
          recipe: [{ inventoryItemId: 'inv-beans', quantity: 18 }],
        },
      });
      assert.equal(coffeeRes.status, 200);

      const supRes = await srv.request('/api/suppliers', {
        method: 'POST',
        body: { id: 'sup-acc', name: 'مورد بن', phone: '01000000002', balance: 0 },
      });
      assert.equal(supRes.status, 200);

      const shiftRes = await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: crypto.randomUUID(), startBalance: 0 },
      });
      assert.equal(shiftRes.status, 200);
      const shiftId = shiftRes.json.id;

      const checkLedgerMatchesQty = async expectedQty => {
        const invList = await srv.request('/api/inventory');
        const beans = invList.json.find(i => i.id === 'inv-beans');
        assert.equal(beans.warehouseQuantities['wh-acc'], expectedQty);

        const movs = await srv.request('/api/stock-movements');
        const sumDelta = movs.json
          .filter(m => m.itemId === 'inv-beans' && m.warehouseId === 'wh-acc')
          .reduce((s, m) => s + Number(m.delta ?? m.quantity ?? 0), 0);
        assert.equal(Math.round(sumDelta * 1000) / 1000, expectedQty);
        return beans;
      };

      // Sell 8 + 2 coffees (= 10 coffees, cost 72 + 18 = 90) -> 820g
      const sale8 = await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          createdAt: new Date().toISOString(),
          source: 'pos',
          lines: [{ menuItemId: 'menu-acc-coffee', quantity: 8, unitPriceShown: 25 }],
          payment: { method: 'cash', received: 200 },
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(sale8.status, 200);

      const sale2Id = crypto.randomUUID();
      const sale2 = await srv.request('/api/sales', {
        method: 'POST',
        body: {
          id: sale2Id,
          orderNumber: `${code}-000002`,
          createdAt: new Date().toISOString(),
          source: 'pos',
          lines: [{ menuItemId: 'menu-acc-coffee', quantity: 2, unitPriceShown: 25 }],
          payment: { method: 'cash', received: 50 },
          orderType: 'takeaway',
          shiftId,
        },
      });
      assert.equal(sale2.status, 200);
      assert.equal(Math.round((sale8.json.costTotal + sale2.json.costTotal) * 100) / 100, 90);
      await checkLedgerMatchesQty(820);

      // Void 2-coffee order with restock -> 856g
      const voidRes = await srv.request(`/api/sales/${sale2Id}/void`, {
        method: 'POST',
        body: { id: crypto.randomUUID(), reason: 'إلغاء مع إرجاع', restock: true, shiftId },
      });
      assert.equal(voidRes.status, 200);
      await checkLedgerMatchesQty(856);

      // Credit purchase 500g @ 0.8 -> 1356g, supplier +400, treasury unchanged, cost 0.6106
      const beforeTreasury = await srv.request('/api/treasury/summary');
      const purRes = await srv.request('/api/purchases', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(),
          supplierId: 'sup-acc',
          warehouseId: 'wh-acc',
          invoiceNumber: 'PUR-ACC-1',
          paymentMethod: 'credit',
          items: [{ inventoryItemId: 'inv-beans', quantity: 500, cost: 0.8 }],
        },
      });
      assert.equal(purRes.status, 200);

      const afterTreasury = await srv.request('/api/treasury/summary');
      assert.equal(afterTreasury.json.cashBalance, beforeTreasury.json.cashBalance);
      assert.equal(afterTreasury.json.instapayBalance, beforeTreasury.json.instapayBalance);

      const sups = await srv.request('/api/suppliers');
      assert.equal(sups.json.find(s => s.id === 'sup-acc').balance, 400);

      const beansAfterPur = await checkLedgerMatchesQty(1356);
      assert.ok(Math.abs(beansAfterPur.costPerUnit - 0.6106) <= 0.0002, `expected ~0.6106, got ${beansAfterPur.costPerUnit}`);

      // 2 concurrent clients selling 10 coffees each simultaneously -> 996g
      const [c1, c2] = await Promise.all([
        srv.request('/api/sales', {
          method: 'POST',
          body: {
            id: crypto.randomUUID(),
            orderNumber: `${code}-000003`,
            createdAt: new Date().toISOString(),
            source: 'pos',
            lines: [{ menuItemId: 'menu-acc-coffee', quantity: 10, unitPriceShown: 25 }],
            payment: { method: 'cash', received: 250 },
            orderType: 'takeaway',
            shiftId,
          },
        }),
        srv.request('/api/sales', {
          method: 'POST',
          body: {
            id: crypto.randomUUID(),
            orderNumber: `${code}-000004`,
            createdAt: new Date().toISOString(),
            source: 'pos',
            lines: [{ menuItemId: 'menu-acc-coffee', quantity: 10, unitPriceShown: 25 }],
            payment: { method: 'cash', received: 250 },
            orderType: 'takeaway',
            shiftId,
          },
        }),
      ]);
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
      await checkLedgerMatchesQty(996);
    } finally {
      await srv.stop();
    }
  });
}

test('[SQLite] Batch 1 Acceptance — .data copy upgrade preserves 13 orders (2722) and balances across restarts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-b1-data-'));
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

  let srv1;
  let srv2;
  try {
    srv1 = await startTestServer({ seedDbPath: copyDb });
    const login1 = await srv1.request('/api/auth/login', {
      method: 'POST',
      body: { username: adminUser, password: adminPass },
    });
    assert.equal(login1.status, 200);

    const o1 = await srv1.request('/api/orders');
    const c1 = await srv1.request('/api/customers');
    const s1 = await srv1.request('/api/suppliers');
    assert.equal(o1.json.length, preOrders.cnt);
    assert.equal(o1.json.reduce((sum, o) => sum + o.total, 0), preOrders.sum_total);
    assert.equal(c1.json.reduce((sum, c) => sum + c.balance, 0), preCust.sum_bal);
    assert.equal(s1.json.reduce((sum, s) => sum + s.balance, 0), preSup.sum_bal);

    // Copy persisted DB and restart a second time (H7 idempotency)
    const restartDb = path.join(tmpDir, 'restart.db');
    for (const s of ['', '-wal', '-shm']) {
      if (fs.existsSync(srv1.dbPath + s)) {
        fs.copyFileSync(srv1.dbPath + s, restartDb + s);
      }
    }
    await srv1.stop();
    srv1 = null;

    srv2 = await startTestServer({ seedDbPath: restartDb });
    const login2 = await srv2.request('/api/auth/login', {
      method: 'POST',
      body: { username: adminUser, password: adminPass },
    });
    assert.equal(login2.status, 200);

    const o2 = await srv2.request('/api/orders');
    const c2 = await srv2.request('/api/customers');
    const s2 = await srv2.request('/api/suppliers');
    assert.equal(o2.json.length, preOrders.cnt);
    assert.equal(o2.json.reduce((sum, o) => sum + o.total, 0), preOrders.sum_total);
    assert.equal(c2.json.reduce((sum, c) => sum + c.balance, 0), preCust.sum_bal);
    assert.equal(s2.json.reduce((sum, s) => sum + s.balance, 0), preSup.sum_bal);
  } finally {
    if (srv1) await srv1.stop();
    if (srv2) await srv2.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('[SQLite] Batch 1 Gate 1.6 #4 — 5 offline sales -> 401 pauses queue -> re-login drains all 5 once with exact stock and shift drawer', async () => {
  const srv = await startTestServer({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
  try {
    const login = await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'TestAdmin!123' },
    });
    assert.equal(login.status, 200);

    const dev = await srv.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'GATE4-POS' },
    });
    assert.equal(dev.status, 200);
    const code = dev.json.code;

    const whRes = await srv.request('/api/warehouses', {
      method: 'POST',
      body: { id: 'wh-g4', name: 'مخزن بوابة 4', location: 'Main' },
    });
    assert.equal(whRes.status, 200);

    assert.equal((await srv.request('/api/settings', {
      method: 'POST',
      body: { salesWarehouseId: 'wh-g4' },
    })).status, 200);

    assert.equal((await srv.request('/api/inventory', {
      method: 'POST',
      body: {
        id: 'g4-beans',
        nameAr: 'بن',
        nameEn: 'Beans',
        unit: 'g',
        minLevel: 50,
        costPerUnit: 0.5,
        warehouseQuantities: { 'wh-g4': 1000 },
      },
    })).status, 200);

    assert.equal((await srv.request('/api/menu', {
      method: 'POST',
      body: {
        id: 'g4-coffee',
        nameAr: 'قهوة',
        nameEn: 'Coffee',
        basePrice: 20,
        cost: 9,
        categoryId: 'cat-001',
        available: true,
        variants: [],
        addons: [],
        recipe: [{ inventoryItemId: 'g4-beans', quantity: 18 }],
      },
    })).status, 200);

    const openShift = await srv.request('/api/shifts/open', {
      method: 'POST',
      body: { id: 'g4-shift', startBalance: 200, warehouseId: 'wh-g4' },
    });
    assert.equal(openShift.status, 200);

    // Build 5 offline sales queued while server is down
    const itemsMap = new Map();
    for (let i = 1; i <= 5; i += 1) {
      const orderId = `${code}-${String(i).padStart(6, '0')}`;
      itemsMap.set(`sq-${i}`, {
        id: `sq-${i}`,
        recordKey: `sales:${orderId}`,
        entity: 'sales',
        operation: 'create',
        timestamp: 1000 + i,
        retries: 0,
        status: 'pending',
        data: {
          id: orderId,
          orderNumber: orderId,
          createdAt: new Date().toISOString(),
          source: 'pos',
          orderType: 'takeaway',
          shiftId: 'g4-shift',
          lines: [{ menuItemId: 'g4-coffee', quantity: 1, unitPriceShown: 20 }],
          discount: 0,
          payment: { method: 'cash', received: 20 },
        },
      });
    }
    const store = {
      all: () => Array.from(itemsMap.values()),
      save: async (item) => { itemsMap.set(item.id, item); },
      remove: async (id) => { itemsMap.delete(id); },
    };

    // Pass 1: server unreachable / 503 -> all 5 stay pending
    const pass1 = await processQueueItems(store.all(), async () => {
      const err = new Error('Service Unavailable');
      err.status = 503;
      throw err;
    }, store);
    assert.equal(pass1.transientFailures, 5);
    assert.equal(store.all().length, 5);
    assert.ok(store.all().every(it => it.status === 'pending'));

    // Pass 2: session expired (logout / missing cookie -> real 401) -> queue pauses without needs_review
    await srv.request('/api/auth/logout', { method: 'POST' });
    const pass2 = await processQueueItems(store.all(), async (item) => {
      const r = await srv.request('/api/sales', { method: 'POST', body: item.data });
      if (r.status >= 400) {
        const err = new Error(r.json?.error || `HTTP ${r.status}`);
        err.status = r.status;
        throw err;
      }
      return r.json;
    }, store);
    assert.equal(pass2.stoppedOnAuth, true);
    assert.equal(store.all().length, 5);
    assert.ok(store.all().every(it => it.status === 'pending'));

    // Pass 3: re-login -> all 5 drain cleanly once
    const relogin = await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'TestAdmin!123' },
    });
    assert.equal(relogin.status, 200);

    const pass3 = await processQueueItems(store.all(), async (item) => {
      const r = await srv.request('/api/sales', { method: 'POST', body: item.data });
      if (r.status >= 400) {
        const err = new Error(r.json?.error || `HTTP ${r.status}`);
        err.status = r.status;
        throw err;
      }
      return r.json;
    }, store);
    assert.equal(pass3.stoppedOnAuth, false);
    assert.equal(pass3.processed, 5);
    assert.equal(store.all().length, 0);

    const ordersRes = await srv.request('/api/orders');
    assert.equal(ordersRes.status, 200);
    assert.equal(ordersRes.json.filter(o => o.shiftId === 'g4-shift' && o.status === 'completed').length, 5);

    const invRes = await srv.request('/api/inventory');
    assert.equal(invRes.status, 200);
    const beans = invRes.json.find(x => x.id === 'g4-beans');
    assert.equal(beans.warehouseQuantities['wh-g4'], 910);

    const closeRes = await srv.request('/api/shifts/g4-shift/close', {
      method: 'POST',
      body: { id: crypto.randomUUID(), actualBalance: 300 },
    });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.json.cashSales, 100);
    assert.equal(closeRes.json.expectedBalance, 300);
    assert.equal(closeRes.json.variance, 0);
  } finally {
    await srv.stop();
  }
});
