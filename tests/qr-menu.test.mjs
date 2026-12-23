import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { MENU_SECTIONS, sectionOf, sortCategories } from '../core/menuSections.mjs';
import { analyzeChanges, effectiveFeatures, isWriteAllowed, presetChanges } from '../core/modules.mjs';
import { plan, apply } from '../scripts/menu-sections.mjs';

test('every category falls into one of the three sections', () => {
  const key = (nameAr, nameEn, id) => sectionOf({ id, nameAr, nameEn }).key;
  assert.equal(key('المشروبات الساخنة', 'Hot Drinks'), 'hot');
  assert.equal(key('المشروبات الباردة', 'Cold Drinks'), 'cold');
  assert.equal(key('ميلك شيك', 'Milkshake'), 'cold');
  assert.equal(key('ايس كوفي', 'Ice Coffee'), 'cold');
  assert.equal(key('الحلويات', 'Desserts'), 'desserts');
  assert.equal(key('شيشه', 'shisha', 'cat-003'), 'desserts');
  assert.equal(key('مشروبات', 'Drinks', 'cat-001'), 'hot', 'an unclear name keeps its own section');
  assert.deepEqual(sortCategories([{ id: 'x' }, ...[...MENU_SECTIONS].reverse()]).map(c => c.id), ['cat-001', 'cat-002', 'cat-003', 'x']);
});

test('QR ordering is an extra: off by default, on from the super admin', () => {
  const base = effectiveFeatures({});
  assert.ok(base.has('page:qr'));
  assert.ok(!base.has('cap:qr.ordering'));
  assert.ok(!isWriteAllowed(base, 'POST', '/public/orders', {}));
  assert.ok(!isWriteAllowed(base, 'POST', '/customer-orders', {}));
  const on = analyzeChanges({}, [{ key: 'cap:qr.ordering', enabled: true }]);
  assert.ok(on.ok && on.next.has('cap:qr.ordering'));
  assert.ok(isWriteAllowed(on.next, 'POST', '/public/orders', {}));
  assert.ok(!analyzeChanges(on, [{ key: 'module:qr', enabled: false }]).next.has('cap:qr.ordering'));
  assert.ok(presetChanges(on, 'cafe').some(c => c.key === 'cap:qr.ordering' && c.enabled === null), 'a preset resets it');
});

for (const [db, start] of [['SQLite', startTestServer], ['PostgreSQL', startPgTestServer]]) {
  test(`${db}: the cashier's out-of-stock switch reaches the QR menu`, async () => {
    const srv = await start({ env: { TEST_PLATFORM_MODULES: JSON.stringify({ 'cap:qr.ordering': false, employees: true }) } });
    try {
      const admin = srv.createClient();
      await admin.loginAs('admin');
      const add = (id, categoryId, variants = []) => admin.request('/api/menu', { method: 'POST', body: {
        id, nameAr: id, nameEn: `${id} en`, basePrice: 20, cost: 7, categoryId, available: true, variants, addons: [], recipe: [] } });
      for (const args of [['q-tea', 'cat-001'], ['q-juice', 'cat-002', [{ id: 'v', nameAr: 'كبير', nameEn: 'Large', price: 30 }]], ['q-lost', 'gone']]) {
        assert.equal((await add(...args)).status, 200);
      }
      assert.equal((await admin.request('/api/employees', { method: 'POST', body: { id: 'q-emp', nameAr: 'كاشير', nameEn: 'Cashier', role: 'cashier', username: 'q_cashier', password: 'UserPass!123', status: 'active' } })).status < 300, true);
      const cashier = srv.createClient();
      assert.equal((await cashier.login('q_cashier', 'UserPass!123')).status, 200);

      const customer = srv.createClient();
      const menu = async () => {
        const r = await customer.request('/api/public/qr-menu');
        assert.equal(r.status, 200);
        return r.json;
      };
      const find = (m, id) => m.sections.flatMap(s => s.items).find(i => i.id === id);

      const first = await menu();
      assert.deepEqual([first.open, first.ordering], [true, false]);
      assert.deepEqual(first.sections.map(s => s.nameEn), ['Hot Drinks', 'Cold Drinks', 'Desserts']);
      assert.ok(first.sections[0].items.some(i => i.id === 'q-tea'));
      assert.ok(first.sections[2].items.some(i => i.id === 'q-lost'), 'an item without a category still shows');
      assert.deepEqual(find(first, 'q-juice').sizes, [{ nameAr: 'كبير', nameEn: 'Large', price: 30 }]);
      assert.ok(!('cost' in find(first, 'q-tea')), 'costs stay private');

      const set = (client, id, body) => client.request(`/api/menu/${id}/availability`, { method: 'PUT', body });
      assert.equal((await set(cashier, 'q-tea', { available: false })).status, 200);
      const row = (await admin.request('/api/menu')).json.find(i => i.id === 'q-tea');
      assert.deepEqual([row.available, row.basePrice, row.cost, row.nameAr].map(v => (v === 0 ? false : v)), [false, 20, 7, 'q-tea'], 'nothing else changed');
      assert.equal(find(await menu(), 'q-tea').available, false);
      assert.equal((await set(cashier, 'q-tea', { available: true })).status, 200);
      assert.equal(find(await menu(), 'q-tea').available, true);

      assert.equal((await set(cashier, 'q-tea', { available: 'no' })).status, 422);
      assert.equal((await set(cashier, 'nothing', { available: false })).status, 404);
      assert.equal((await set(customer, 'q-tea', { available: false })).status, 401);
      assert.equal((await cashier.request('/api/menu/q-tea', { method: 'PUT', body: { ...row, basePrice: 1 } })).status, 403, 'a cashier still cannot edit items');
      const log = JSON.stringify((await admin.request('/api/audit-logs')).json);
      assert.ok(log.includes('menu.availability'));

      assert.equal((await customer.request('/api/public/orders', { method: 'POST', body: { customerName: 'x', tableNumber: '1', items: [{ id: 'q-tea', quantity: 1 }] } })).status, 403);
      assert.equal((await admin.request('/api/categories', { method: 'POST', body: { id: 'c9', nameAr: 'بيتزا', nameEn: 'Pizza' } })).status, 422, 'sections are fixed');
    } finally { await srv.stop(); }
  });
}

test('a switched-off QR page gives no items away', async () => {
  const srv = await startTestServer({ env: { TEST_PLATFORM_MODULES: JSON.stringify({ qr: false }) } });
  try {
    const { json } = await srv.createClient().request('/api/public/qr-menu');
    assert.equal(json.open, false);
    assert.equal(json.ordering, false);
    assert.ok(json.sections.every(s => s.items.length === 0));
  } finally { await srv.stop(); }
});

test('the category migration keeps every item and can run twice', async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE categories (id VARCHAR(100) PRIMARY KEY, name_ar TEXT, name_en TEXT, icon TEXT, updated_at TIMESTAMPTZ);
    CREATE TABLE menu_items (id TEXT PRIMARY KEY, name_ar TEXT, category_id TEXT, updated_at TIMESTAMPTZ);
    INSERT INTO categories VALUES ('cat-001','المشروبات الساخنة','Hot Drinks'),('cat-002','المشروبات الباردة','Cold Drinks'),
      ('cat-003','شيشه','shisha'),('CAT-1','ميلك شيك','Milkshake'),('CAT-2','ايس كوفي','Ice Coffee');
    INSERT INTO menu_items VALUES ('a','شاي','cat-001'),('b','ليمون','cat-002'),('c','اوريو','CAT-1'),('d','فرابيه','CAT-2');`);
  await apply(db, await plan(db));
  const cats = async () => (await db.query('SELECT id, name_ar, name_en FROM categories ORDER BY id')).rows;
  assert.deepEqual(await cats(), MENU_SECTIONS.map(s => ({ id: s.id, name_ar: s.nameAr, name_en: s.nameEn })));
  assert.deepEqual((await db.query('SELECT id, category_id FROM menu_items ORDER BY id')).rows.map(r => `${r.id}:${r.category_id}`), ['a:cat-001', 'b:cat-002', 'c:cat-002', 'd:cat-002']);
  const again = await plan(db);
  assert.deepEqual([again.moves, again.removed], [[], []]);
  await db.close();
});
