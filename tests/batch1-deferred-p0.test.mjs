import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { processQueueItems } from '../services/syncQueueLogic.mjs';
import { buildSalePayloadFromOrder } from '../core/salePayload.mjs';
import { sendToTable, tabLines, tabSignature } from '../features/pos/tableTabs.ts';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

async function setupAdminAndShift(srv, label) {
  assert.equal((await srv.request('/api/auth/login', {
    method: 'POST',
    body: { username: 'elmashad', password: 'TestAdmin!123' },
  })).status, 200);
  const dev = await srv.request('/api/devices/register', {
    method: 'POST',
    body: { deviceKey: crypto.randomUUID(), label },
  });
  const shiftId = crypto.randomUUID();
  assert.equal((await srv.request('/api/shifts/open', {
    method: 'POST',
    body: { id: shiftId, startBalance: 0 },
  })).status, 200);
  return { code: dev.json.code, shiftId };
}

test('B1-R3-4: manager role is allowed to drain another cashier queued sale', async () => {
  const items = [{
    id: 'q-mgr-1',
    entity: 'sales',
    operation: 'create',
    data: { id: 'sale-1', orderNumber: '01-000001' },
    ownerUserId: 'usr-cashier-1',
    status: 'pending',
    timestamp: Date.now(),
    retries: 0,
  }];
  const executed = [];
  const store = {
    all: async () => [...items],
    put: async it => {
      const idx = items.findIndex(x => x.id === it.id);
      if (idx >= 0) items[idx] = it; else items.push(it);
    },
    remove: async id => {
      const idx = items.findIndex(x => x.id === id);
      if (idx >= 0) items.splice(idx, 1);
    },
  };
  const res = await processQueueItems(
    items,
    async it => { executed.push(it.id); },
    store,
    { userId: 'usr-manager-1', role: 'manager' }
  );
  assert.equal(res.processed, 1, 'Manager must be allowed to drain cashier queued sale');
  assert.deepEqual(executed, ['q-mgr-1']);
});

test('B1-R3-5: tables with a queued sale in sync queue are marked pending sync and blocked from double payment', async () => {
  const mod = await import('../core/salePayload.mjs');
  assert.equal(typeof mod.getPendingSyncTableIds, 'function', 'getPendingSyncTableIds must be exported from core/salePayload.mjs');
  const pending = mod.getPendingSyncTableIds([
    { entity: 'sales', operation: 'create', status: 'pending', data: { id: 's1', table: { id: 't-1' } } },
    { entity: 'orders', operation: 'create', status: 'needs_review', data: { id: 's2', table: { id: 't-2' } } },
    { entity: 'sales', operation: 'create', status: 'pending', data: { id: 's3' } },
  ]);
  assert.equal(pending.has('t-1'), true);
  assert.equal(pending.has('t-2'), true);
  assert.equal(pending.has('t-3'), false);
});

test('B1-R3-6: behavioral checks for initial-load-only spinner (B1-R2-1) and local table settlement on queued sale (B1-R2-3)', async () => {
  const mod = await import('../core/salePayload.mjs');
  assert.equal(typeof mod.shouldShowLoadingScreen, 'function', 'shouldShowLoadingScreen must be exported');
  assert.equal(typeof mod.canPayTable, 'function', 'canPayTable must be exported');

  // Initial load shows spinner; subsequent background refreshes never unmount the page
  assert.equal(mod.shouldShowLoadingScreen(false), true);
  assert.equal(mod.shouldShowLoadingScreen(true), false);

  // Table with pending queued sale cannot be paid again until synced
  assert.equal(mod.canPayTable('t-1', new Set(['t-1'])), false);
  assert.equal(mod.canPayTable('t-2', new Set(['t-1'])), true);
});

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R4-1: increasing qty on existing tab line prices delta at new menu price (1x18 + 9x20 = 198) and cross-table lineId copy cannot steal old price`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const { code, shiftId } = await setupAdminAndShift(srv, 'R4-1-POS');

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r41-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const tea1 = { id: 'r41-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const t1Open = sendToTable({ id: 't-r41-1', name: 'T-41-1', capacity: 4, status: 'available' }, [tea1], new Date().toISOString(), 'b-r41-1').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: t1Open })).status, 200);
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: { id: 't-r41-2', name: 'T-41-2', capacity: 4, status: 'available', tab: null } })).status, 200);

      // Menu price increases 18 -> 20
      assert.equal((await srv.request('/api/menu/r41-tea', {
        method: 'PUT',
        body: { id: 'r41-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const beforeTables = (await srv.request('/api/tables')).json;
      const srvT1 = beforeTables.find(t => t.id === 't-r41-1');
      const existingLine = srvT1.tab.batches[0].lines[0];
      assert.equal(existingLine.totalItemPrice, 18);

      // 1) Tampered PUT: inflate existing line qty from 1 to 10 -> must price 1 at 18 + 9 at 20 = 198 (NOT 180)
      const inflated = structuredClone(srvT1);
      inflated.tab.batches[0].lines[0].quantity = 10;
      const putInflated = await srv.request('/api/tables/t-r41-1', { method: 'PUT', body: inflated });
      assert.equal(putInflated.status, 200);
      const t1AfterInflate = putInflated.json;
      const linesAfterInflate = tabLines(t1AfterInflate);

      const payT1 = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'table',
          type: 'dine-in',
          tableId: 't-r41-1',
          tableName: 'T-41-1',
          tableSignature: tabSignature(t1AfterInflate),
          paymentMethod: 'cash',
          amountReceived: 198,
          items: linesAfterInflate,
        }, shiftId),
      });
      assert.equal(payT1.status, 200, `Expected 200, got ${payT1.status}: ${payT1.text}`);
      assert.equal(payT1.json.total, 198, '1x18 + 9x20 must equal 198, not 180');

      // 2) Cross-table lineId copy: create another open table t-r41-3 at price 18? Reset menu to 18, open t-r41-3, raise to 20, try copying t-r41-3's lineId onto t-r41-2
      assert.equal((await srv.request('/api/menu/r41-tea', {
        method: 'PUT',
        body: { id: 'r41-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      const t3Open = sendToTable({ id: 't-r41-3', name: 'T-41-3', capacity: 4, status: 'available' }, [tea1], new Date().toISOString(), 'b-r41-3').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: t3Open })).status, 200);
      assert.equal((await srv.request('/api/menu/r41-tea', {
        method: 'PUT',
        body: { id: 'r41-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const srvT3 = (await srv.request('/api/tables')).json.find(t => t.id === 't-r41-3');
      const stolenLineId = srvT3.tab.batches[0].lines[0].lineId;

      const t2Tampered = {
        id: 't-r41-2',
        name: 'T-41-2',
        capacity: 4,
        status: 'occupied',
        tab: {
          openedAt: new Date().toISOString(),
          batches: [{
            id: 'b-steal',
            sentAt: new Date().toISOString(),
            status: 'pending',
            lines: [{ ...tea1, lineId: stolenLineId, quantity: 2, totalItemPrice: 18 }],
          }],
        },
      };
      const putT2 = await srv.request('/api/tables/t-r41-2', { method: 'PUT', body: t2Tampered });
      assert.equal(putT2.status, 200);
      const linesT2 = tabLines(putT2.json);
      assert.equal(linesT2[0].totalItemPrice, 20, 'Copied lineId from another table must be priced at current menu price (20), not old price (18)');
    } finally {
      await srv.stop();
    }
  });
}
