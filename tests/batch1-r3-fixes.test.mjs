import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { createLegacyFixtureDb } from './fixtures/legacyDb.mjs';
import { buildSalePayloadFromOrder } from '../core/salePayload.mjs';
import { sendToTable, tabSignature, tabLines } from '../features/pos/tableTabs.ts';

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
  assert.equal(dev.status, 200);

  const shiftId = crypto.randomUUID();
  assert.equal((await srv.request('/api/shifts/open', {
    method: 'POST',
    body: { id: shiftId, startBalance: 0 },
  })).status, 200);

  return { code: dev.json.code, shiftId };
}

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R3-1: server ignores tampered price=1 on PUT /api/tables and bills menu price 18x2=36`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const { code, shiftId } = await setupAdminAndShift(srv, 'R3-1-POS');

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'r31-tea',
          nameAr: 'شاي',
          nameEn: 'Tea',
          basePrice: 18,
          cost: 3,
          categoryId: 'cat-001',
          available: true,
          variants: [],
          addons: [],
          recipe: [],
        },
      })).status, 200);

      // Create empty table first
      const baseTable = { id: 't-r31', name: 'T-31', capacity: 4, status: 'available', tab: null };
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: baseTable })).status, 200);

      // Tampered client writes price=1 (menu is 18), qty=2 via PUT /api/tables/:id
      const tamperedLine = {
        id: 'r31-tea',
        nameAr: 'شاي',
        nameEn: 'Tea',
        basePrice: 1,
        quantity: 2,
        selectedAddons: [],
        notes: '',
        totalItemPrice: 1,
      };
      const tamperedTable = sendToTable(baseTable, [tamperedLine], new Date().toISOString(), 'b-r31').value;
      const putRes = await srv.request('/api/tables/t-r31', { method: 'PUT', body: tamperedTable });

      if (putRes.status >= 400) {
        // Rejection of tampered write is also acceptable per spec
        assert.ok(putRes.status === 422 || putRes.status === 400 || putRes.status === 409);
        return;
      }

      assert.equal(putRes.status, 200);
      const listRes = await srv.request('/api/tables');
      assert.equal(listRes.status, 200);
      const serverTable = listRes.json.find(t => t.id === 't-r31');
      const linesOnServer = tabLines(serverTable);
      assert.equal(linesOnServer.length, 1);
      assert.equal(linesOnServer[0].totalItemPrice, 18, 'Server must price new table line from menu (18), not client (1)');

      const saleRes = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'table',
          type: 'dine-in',
          tableId: 't-r31',
          tableName: 'T-31',
          tableSignature: tabSignature(serverTable),
          paymentMethod: 'cash',
          amountReceived: 36,
          items: linesOnServer,
        }, shiftId),
      });
      assert.equal(saleRes.status, 200, `Expected 200, got ${saleRes.status}: ${saleRes.text}`);
      assert.equal(saleRes.json.total, 36, 'Bill total must be 36 (18 * 2), never 2');
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R3-2: same item at two prices (18 then 20) splits 18 accurately and full pay totals 38`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const { code, shiftId } = await setupAdminAndShift(srv, 'R3-2-POS');

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: {
          id: 'r32-tea',
          nameAr: 'شاي',
          nameEn: 'Tea',
          basePrice: 18,
          cost: 3,
          categoryId: 'cat-001',
          available: true,
          variants: [],
          addons: [],
          recipe: [],
        },
      })).status, 200);

      // Create two tables: t-r32a (for split test) and t-r32b (for full pay test)
      const tea18 = {
        id: 'r32-tea',
        nameAr: 'شاي',
        nameEn: 'Tea',
        basePrice: 18,
        quantity: 1,
        selectedAddons: [],
        notes: '',
        totalItemPrice: 18,
      };
      const tA1 = sendToTable({ id: 't-r32a', name: 'T-32A', capacity: 4, status: 'available' }, [tea18], new Date().toISOString(), 'b-32a-1').value;
      const tB1 = sendToTable({ id: 't-r32b', name: 'T-32B', capacity: 4, status: 'available' }, [tea18], new Date().toISOString(), 'b-32b-1').value;
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tA1 })).status, 200);
      assert.equal((await srv.request('/api/tables', { method: 'POST', body: tB1 })).status, 200);

      // Change menu price 18 -> 20 while tables are open
      assert.equal((await srv.request('/api/menu/r32-tea', {
        method: 'PUT',
        body: {
          id: 'r32-tea',
          nameAr: 'شاي',
          nameEn: 'Tea',
          basePrice: 20,
          cost: 3,
          categoryId: 'cat-001',
          available: true,
          variants: [],
          addons: [],
          recipe: [],
        },
      })).status, 200);

      // Fetch server tables (with lineIds) and add a second round of tea at 20
      const listBefore = (await srv.request('/api/tables')).json;
      const sA1 = listBefore.find(t => t.id === 't-r32a');
      const sB1 = listBefore.find(t => t.id === 't-r32b');

      const tea20 = {
        id: 'r32-tea',
        nameAr: 'شاي',
        nameEn: 'Tea',
        basePrice: 20,
        quantity: 1,
        selectedAddons: [],
        notes: '',
        totalItemPrice: 20,
      };
      const tA2 = sendToTable(sA1, [tea20], new Date().toISOString(), 'b-32a-2').value;
      const tB2 = sendToTable(sB1, [tea20], new Date().toISOString(), 'b-32b-2').value;
      assert.equal((await srv.request('/api/tables/t-r32a', { method: 'PUT', body: tA2 })).status, 200);
      assert.equal((await srv.request('/api/tables/t-r32b', { method: 'PUT', body: tB2 })).status, 200);

      const listTwoRounds = (await srv.request('/api/tables')).json;
      const sA2 = listTwoRounds.find(t => t.id === 't-r32a');
      const sB2 = listTwoRounds.find(t => t.id === 't-r32b');

      const linesA = tabLines(sA2);
      assert.equal(linesA.length, 2, 'Table A must have 2 distinct price lines (18 and 20)');
      const lineA18 = linesA.find(l => l.totalItemPrice === 18);
      const lineA20 = linesA.find(l => l.totalItemPrice === 20);
      assert.ok(lineA18 && lineA18.lineId, 'Line at 18 must have a stable lineId');
      assert.ok(lineA20 && lineA20.lineId, 'Line at 20 must have a stable lineId');
      assert.notEqual(lineA18.lineId, lineA20.lineId);

      // 1) Split pay the 18 line -> total must be 18, and only the 20 line remains on server
      const splitRes = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000001`,
          source: 'split',
          type: 'dine-in',
          tableId: 't-r32a',
          tableName: 'T-32A',
          tableSignature: tabSignature(sA2),
          tableSplit: true,
          paymentMethod: 'cash',
          amountReceived: 18,
          items: [lineA18],
        }, shiftId),
      });
      assert.equal(splitRes.status, 200, `Split failed: ${splitRes.status} ${splitRes.text}`);
      assert.equal(splitRes.json.total, 18, 'Split of 18 line must total 18, not 20');

      const afterSplitTables = (await srv.request('/api/tables')).json;
      const remainingA = tabLines(afterSplitTables.find(t => t.id === 't-r32a'));
      assert.equal(remainingA.length, 1, 'Only 1 line should remain on table A after split');
      assert.equal(remainingA[0].totalItemPrice, 20, 'Remaining line on server must be the 20 line');
      assert.equal(remainingA[0].lineId, lineA20.lineId, 'Remaining lineId must match the 20 line');

      // 2) Full pay table B (18 + 20) -> total must be 38
      const linesB = tabLines(sB2);
      assert.equal(linesB.length, 2);
      const fullRes = await srv.request('/api/sales', {
        method: 'POST',
        body: buildSalePayloadFromOrder({
          id: crypto.randomUUID(),
          orderNumber: `${code}-000002`,
          source: 'table',
          type: 'dine-in',
          tableId: 't-r32b',
          tableName: 'T-32B',
          tableSignature: tabSignature(sB2),
          paymentMethod: 'cash',
          amountReceived: 38,
          items: linesB,
        }, shiftId),
      });
      assert.equal(fullRes.status, 200, `Full pay failed: ${fullRes.status} ${fullRes.text}`);
      assert.equal(fullRes.json.total, 38, 'Full pay of 18 + 20 must total 38');

      const afterFullTables = (await srv.request('/api/tables')).json;
      const finalB = afterFullTables.find(t => t.id === 't-r32b');
      assert.equal(finalB.status, 'available');
      assert.equal(finalB.tab, null);
    } finally {
      await srv.stop();
    }
  });
}

test('B1-R3-3: Layout.tsx shift close modal blocks empty balance, handles errors without closing/logout, and disables button while saving', async () => {
  const layoutSrc = fs.readFileSync(path.resolve('components/Layout.tsx'), 'utf8');
  assert.match(layoutSrc, /executeShiftClose/, 'Layout.tsx must use executeShiftClose flow');
  assert.match(layoutSrc, /disabled=\{isClosingShift\}/, 'Layout.tsx must disable close-shift button while saving');

  const { executeShiftClose } = await import('../core/shiftCloseFlow.mjs');

  // 1) Empty balance -> no request sent, error shown, modal stays open
  let calls = 0;
  let modalOpen = true;
  let loggedOut = false;
  let shownError = '';
  let submitting = false;

  await executeShiftClose({
    rawBalance: '   ',
    isSubmitting: submitting,
    setIsSubmitting: v => { submitting = v; },
    closeShift: async () => { calls += 1; return { id: 's1' }; },
    onEmptyError: msg => { shownError = msg; },
    onError: msg => { shownError = msg; },
    onSuccess: () => { modalOpen = false; },
    onLogout: () => { loggedOut = true; },
  });
  assert.equal(calls, 0, 'Empty balance must NOT send any closeShift request');
  assert.ok(shownError.length > 0, 'Empty balance must surface an error message');
  assert.equal(modalOpen, true, 'Modal must stay open when balance is empty');
  assert.equal(loggedOut, false, 'Must not logout when balance is empty');

  // 2) Server error (500) -> error shown, modal stays open, no logout, submitting resets
  calls = 0;
  modalOpen = true;
  loggedOut = false;
  shownError = '';
  submitting = false;

  await executeShiftClose({
    rawBalance: '100',
    isSubmitting: submitting,
    setIsSubmitting: v => { submitting = v; },
    closeShift: async () => { calls += 1; throw new Error('HTTP 500: DB error'); },
    onEmptyError: msg => { shownError = msg; },
    onError: msg => { shownError = msg; },
    onSuccess: () => { modalOpen = false; },
    onLogout: () => { loggedOut = true; },
  });
  assert.equal(calls, 1);
  assert.match(shownError, /500|DB error/);
  assert.equal(modalOpen, true, 'Modal must stay open on closeShift error');
  assert.equal(loggedOut, false, 'Must not logout on closeShift error');
  assert.equal(submitting, false, 'Submitting lock must reset after error');

  // 3) Double-click while submitting -> ignored
  calls = 0;
  await executeShiftClose({
    rawBalance: '100',
    isSubmitting: true,
    setIsSubmitting: () => {},
    closeShift: async () => { calls += 1; return { id: 's1' }; },
    onEmptyError: () => {},
    onError: () => {},
    onSuccess: () => {},
    onLogout: () => {},
  });
  assert.equal(calls, 0, 'Must ignore click while already submitting');
});

test('[SQLite] B1-R3-2 migration: legacy open tables without lineId are migrated once', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-r3-mig-'));
  const seedPath = path.join(tmpDir, 'legacy.db');
  createLegacyFixtureDb(seedPath);
  const db = new DatabaseSync(seedPath);
  try {
    db.exec('ALTER TABLE tables ADD COLUMN tab TEXT');
  } catch { /* column may already exist */ }
  const legacyTab = {
    openedAt: '2026-12-17T10:00:00.000Z',
    batches: [{
      id: 'b-legacy-1',
      sentAt: '2026-12-17T10:00:00.000Z',
      status: 'pending',
      lines: [
        { id: 'tea-1', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 2, selectedAddons: [], notes: '', totalItemPrice: 18 },
      ],
    }],
  };
  db.prepare("INSERT OR REPLACE INTO tables (id, name, capacity, status, tab) VALUES ('t-leg-1', 'T-LEG', 4, 'occupied', ?)").run(JSON.stringify(legacyTab));
  db.close();

  const srv = await startTestServer({ seedDbPath: seedPath });
  try {
    assert.equal((await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'LegacyAdmin!123' },
    })).status, 200);

    const listRes = await srv.request('/api/tables');
    assert.equal(listRes.status, 200);
    const migrated = listRes.json.find(t => t.id === 't-leg-1');
    assert.ok(migrated && migrated.tab && migrated.tab.batches.length === 1);
    const line0 = migrated.tab.batches[0].lines[0];
    assert.equal(line0.lineId, 'b-legacy-1:0', 'Legacy open table line must receive stable lineId');
    assert.equal(line0.totalItemPrice, 18, 'Legacy open table price must be preserved');
  } finally {
    await srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
