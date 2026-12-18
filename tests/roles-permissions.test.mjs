import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/server.mjs';

test('Roles & Permissions: distinct employee roles, custom role CRUD, /api/auth/me permissions, and RBAC enforcement', async () => {
  const srv = await startTestServer({
    env: {
      TEST_ADMIN_PASSWORD: 'AdminPass!123',
      TEST_PLATFORM_MODULES: JSON.stringify({ treasury: true, purchases: true, suppliers: true, inventory: true, employees: true }),
    },
  });
  try {
    const admin = srv.createClient();
    await admin.loginAs('admin');

    // 1. /api/roles returns built-in roles + catalog
    const rolesRes = await admin.request('/api/roles');
    assert.equal(rolesRes.status, 200);
    assert.ok(Array.isArray(rolesRes.json.roles) && rolesRes.json.roles.length >= 9);
    assert.ok(Array.isArray(rolesRes.json.catalog) && rolesRes.json.catalog.length >= 15);

    // 2. Create custom role (inventory_lead)
    const createRoleRes = await admin.request('/api/roles', {
      method: 'POST',
      body: {
        nameAr: 'مشرف مخزن مخصص',
        nameEn: 'Inventory Lead',
        homePath: '/inventory',
        grants: [
          { resource: 'inventory', action: 'view', scope: 'all' },
          { resource: 'inventory', action: 'create', scope: 'all' },
          { resource: 'stock_movements', action: 'view', scope: 'all' },
        ],
        fieldRules: [],
      },
    });
    assert.equal(createRoleRes.status, 200);
    const customSlug = createRoleRes.json.slug;
    assert.equal(customSlug, 'inventory_lead');

    // 3. Create employees with accountant, chef, and custom role
    for (const [id, name, role, username] of [
      ['emp-acc-t1', 'محاسب اختبار', 'accountant', 'acc_test1'],
      ['emp-chef-t1', 'شيف اختبار', 'chef', 'chef_test1'],
      ['emp-inv-t1', 'مشرف مخزن', customSlug, 'inv_test1'],
    ]) {
      const r = await admin.request('/api/employees', {
        method: 'POST',
        body: { id, nameAr: name, nameEn: name, role, username, password: 'UserPass!123', status: 'active' },
      });
      assert.equal(r.status, 200);
    }

    // 4. Accountant login: keeps role='accountant', can read treasury & reports, 403 on employees & roles
    const acc = srv.createClient();
    const accLogin = await acc.login('acc_test1', 'UserPass!123');
    assert.equal(accLogin.status, 200);
    assert.equal(accLogin.json.user.role, 'accountant');
    assert.equal((await acc.request('/api/treasury')).status, 200);
    assert.equal((await acc.request('/api/reports/summary?from=2026-01-01&to=2026-12-31')).status, 200);
    assert.equal((await acc.request('/api/employees')).status, 403);
    assert.equal((await acc.request('/api/roles')).status, 403);

    // 5. Chef login: keeps role='chef', homePath='/kitchen', cost stripped on menu, 403 on treasury
    const chef = srv.createClient();
    const chefLogin = await chef.login('chef_test1', 'UserPass!123');
    assert.equal(chefLogin.status, 200);
    assert.equal(chefLogin.json.user.role, 'chef');
    assert.equal(chefLogin.json.user.homePath, '/kitchen');
    const chefMenu = await chef.request('/api/menu');
    assert.equal(chefMenu.status, 200);
    assert.equal('cost' in chefMenu.json[0], false);
    assert.equal((await chef.request('/api/treasury')).status, 403);

    // 6. Custom role login: keeps slug='inventory_lead', can read inventory & stock-movements, 403 on treasury & purchases
    const inv = srv.createClient();
    const invLogin = await inv.login('inv_test1', 'UserPass!123');
    assert.equal(invLogin.status, 200);
    assert.equal(invLogin.json.user.role, customSlug);
    assert.equal(invLogin.json.user.homePath, '/inventory');
    assert.equal((await inv.request('/api/inventory')).status, 200);
    assert.equal((await inv.request('/api/stock-movements')).status, 200);
    assert.equal((await inv.request('/api/treasury')).status, 403);
    assert.equal((await inv.request('/api/purchases')).status, 403);
  } finally {
    await srv.stop();
  }
});

test('Roles & Permissions: catalog hides disabled tenant modules (e.g. gaming)', async () => {
  const srv = await startTestServer({
    env: {
      TEST_ADMIN_PASSWORD: 'AdminPass!123',
      TEST_PLATFORM_MODULES: JSON.stringify({ playstation: false, billiard: false, treasury: true }),
    },
  });
  try {
    const admin = srv.createClient();
    await admin.loginAs('admin');
    const rolesRes = await admin.request('/api/roles');
    assert.equal(rolesRes.status, 200);
    const ids = new Set(rolesRes.json.catalog.map(c => c.id));
    assert.equal(ids.has('gaming'), false, 'disabled gaming modules must not appear in roles catalog');
    assert.equal(ids.has('treasury'), true, 'enabled treasury module must appear in roles catalog');
  } finally {
    await srv.stop();
  }
});

test('Roles catalog follows the sections this tenant has switched on', async () => {
  const ids = async (modules) => {
    const srv = await startTestServer({
      env: { TEST_ADMIN_PASSWORD: 'AdminPass!123', TEST_PLATFORM_MODULES: JSON.stringify(modules) },
    });
    try {
      const admin = srv.createClient();
      await admin.loginAs('admin');
      const res = await admin.request('/api/roles');
      assert.equal(res.status, 200);
      return res.json.catalog.map(r => r.id);
    } finally {
      await srv.stop();
    }
  };

  const withGaming = await ids({ treasury: true });
  assert.ok(withGaming.includes('gaming'), 'entertainment is listed while its sections are on');
  assert.ok(withGaming.includes('treasury'));

  // Entertainment switched off for the tenant: it must vanish from the roles & permissions screen.
  const withoutGaming = await ids({ playstation: false, billiard: false });
  assert.ok(!withoutGaming.includes('gaming'), 'entertainment is hidden when both gaming sections are off');
  assert.ok(!withoutGaming.includes('treasury'), 'optional sections that were never enabled are hidden');
  assert.ok(withoutGaming.includes('pos'));

  // Only one gaming section on: the resource stays, since it still covers a live page.
  const onlyPlaystation = await ids({ playstation: true, billiard: false });
  assert.ok(onlyPlaystation.includes('gaming'));
});
