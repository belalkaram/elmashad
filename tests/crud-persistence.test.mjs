import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/server.mjs';

// The add / edit / delete buttons call these endpoints through services/api.ts. This proves each one really
// writes to the database: the record is read back from the server after every step.
const ENTITIES = [
  { path: '/api/categories', make: id => ({ id, nameAr: 'قسم اختبار', nameEn: 'Test Cat' }), change: { nameAr: 'قسم معدل' }, field: 'nameAr' },
  { path: '/api/menu', make: id => ({ id, nameAr: 'صنف اختبار', nameEn: 'Test Item', basePrice: 25, cost: 10, categoryId: 'c1', available: true, variants: [], addons: [], recipe: [] }), change: { basePrice: 40 }, field: 'basePrice' },
  { path: '/api/warehouses', make: id => ({ id, name: 'مخزن اختبار', location: 'A' }), change: { name: 'مخزن معدل' }, field: 'name' },
  { path: '/api/customers', make: id => ({ id, name: 'عميل اختبار', phone: '01000000000', balance: 0 }), change: { name: 'عميل معدل' }, field: 'name' },
  { path: '/api/suppliers', make: id => ({ id, name: 'مورد اختبار', phone: '01000000001', balance: 0 }), change: { name: 'مورد معدل' }, field: 'name' },
  { path: '/api/employees', make: id => ({ id, nameAr: 'موظف اختبار', nameEn: 'Test Emp', role: 'waiter', username: `u_${id}`, password: 'UserPass!123', status: 'active' }), change: { nameAr: 'موظف معدل' }, field: 'nameAr' },
];

test('Add, edit and delete endpoints persist to the database', async () => {
  const srv = await startTestServer({
    env: { TEST_ADMIN_PASSWORD: 'AdminPass!123', TEST_PLATFORM_MODULES: JSON.stringify({ employees: true, suppliers: true, inventory: true }) },
  });
  try {
    const admin = srv.createClient();
    await admin.loginAs('admin');
    const list = async path => {
      const r = await admin.request(path);
      assert.equal(r.status, 200, `GET ${path}`);
      return r.json;
    };

    for (const e of ENTITIES) {
      const id = `crud-${e.path.split('/').pop()}-1`;
      const body = e.make(id);

      const created = await admin.request(e.path, { method: 'POST', body });
      assert.equal(created.status, 200, `create ${e.path}: ${JSON.stringify(created.json)}`);
      let row = (await list(e.path)).find(r => r.id === id);
      assert.ok(row, `${e.path}: record is stored after create`);

      const updated = await admin.request(`${e.path}/${id}`, { method: 'PUT', body: { ...body, ...e.change } });
      assert.equal(updated.status, 200, `update ${e.path}: ${JSON.stringify(updated.json)}`);
      row = (await list(e.path)).find(r => r.id === id);
      assert.equal(row?.[e.field], e.change[e.field], `${e.path}: edit is stored`);

      const removed = await admin.request(`${e.path}/${id}`, { method: 'DELETE' });
      assert.equal(removed.status, 200, `delete ${e.path}: ${JSON.stringify(removed.json)}`);
      assert.ok(!(await list(e.path)).some(r => r.id === id), `${e.path}: record is gone after delete`);
    }
  } finally {
    await srv.stop();
  }
});

test('A role without delete permission is refused by the server, so a hidden button cannot be bypassed', async () => {
  const srv = await startTestServer({ env: { TEST_ADMIN_PASSWORD: 'AdminPass!123' } });
  try {
    const admin = srv.createClient();
    await admin.loginAs('admin');
    await admin.request('/api/menu', { method: 'POST', body: { id: 'm-guard', nameAr: 'صنف', nameEn: 'Item', basePrice: 5, cost: 1, categoryId: 'c', variants: [], addons: [], recipe: [] } });
    const made = await admin.request('/api/employees', {
      method: 'POST',
      body: { id: 'emp-w', nameAr: 'ويتر', nameEn: 'Waiter', role: 'waiter', username: 'waiter_g', password: 'UserPass!123', status: 'active' },
    });
    assert.equal(made.status, 200);

    const waiter = srv.createClient();
    assert.equal((await waiter.login('waiter_g', 'UserPass!123')).status, 200);
    assert.equal((await waiter.request('/api/menu/m-guard', { method: 'DELETE' })).status, 403);
    assert.equal((await waiter.request('/api/menu', { method: 'POST', body: { id: 'm-x', nameAr: 'س', nameEn: 'x', basePrice: 1, cost: 0, categoryId: 'c' } })).status, 403);
    assert.ok((await admin.request('/api/menu')).json.some(r => r.id === 'm-guard'), 'the item survived');
  } finally {
    await srv.stop();
  }
});
