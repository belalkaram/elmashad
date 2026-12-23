import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { createLegacyFixtureDb } from './fixtures/legacyDb.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

function collectExpressRoutesOnce() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-routes-'));
  const dbPath = path.join(tmpDir, 'routes.db');
  const script = `
    const fs = require('fs');
    const app = require('./server/index.js');
    const indexSrc = fs.readFileSync('./server/index.js', 'utf8');
    const candidates = [...new Set([...indexSrc.matchAll(/app\\.use\\('([^']+)'/g)].map(m => m[1]))].filter(p => p !== '/api');
    const routes = [];
    function findMount(layer) {
      const matcher = Array.isArray(layer.matchers) && typeof layer.matchers[0] === 'function'
        ? layer.matchers[0]
        : null;
      if (!matcher) return '';
      for (const c of candidates) {
        const m = matcher(c);
        if (m && m.path) return m.path;
      }
      return '';
    }
    function walk(stack, prefix = '') {
      for (const layer of stack || []) {
        if (layer.route) {
          const methods = Object.keys(layer.route.methods || {})
            .filter(m => layer.route.methods[m])
            .map(m => m.toUpperCase());
          const routePath = layer.route.path === '/' ? '' : layer.route.path;
          const fullPath = (prefix + routePath) || '/';
          for (const method of methods) routes.push({ method, path: fullPath });
        } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
          const mount = findMount(layer);
          walk(layer.handle.stack, prefix + mount);
        }
      }
    }
    walk((app.router && app.router.stack) || [], '');
    process.stdout.write(JSON.stringify(routes));
  `;
  try {
    const out = execFileSync(process.execPath, ['-e', script], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        SKIP_LISTEN: '1',
        LOCAL_DB_PATH: dbPath,
        NEON_DATABASE_URL: '',
        DATABASE_URL: '',
      },
      encoding: 'utf8',
    });
    const lastLine = out.trim().split('\n').pop();
    return JSON.parse(lastLine);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const COLLECTED_API_ROUTES = collectExpressRoutesOnce().filter(r => r.path.startsWith('/api/'));

const PUBLIC_API_ROUTES = new Set([
  'GET /api/health',
  'GET /api/features',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/push/ack', // authorised by the one-off token inside the push message (see tests/push.test.mjs)
  'GET /api/public/menu',
  'GET /api/public/qr-menu',
  'GET /api/public/orders/:token',
  'POST /api/public/orders',
  'PUT /api/public/orders/:id',
]);

const CASHIER_ALLOWED_ROUTES = new Set([
  'POST /api/batch', // fans out to GET endpoints, each authorised on its own (see tests/boot-batch.test.mjs)
  'GET /api/auth/me',
  'PUT /api/auth/password',
  'POST /api/auth/password',
  'GET /api/sync/pull',
  'GET /api/categories',
  'GET /api/menu',
  'PUT /api/menu/:id/availability',
  'GET /api/tables',
  'GET /api/customers',
  'GET /api/customers/:id/statement',
  'POST /api/customers',
  'POST /api/customers/:id/collect',
  'PUT /api/customers/:id',
  'GET /api/shifts',
  'POST /api/shifts/open',
  'POST /api/shifts/:id/close',
  'GET /api/orders',
  'POST /api/sales',
  'POST /api/cash/expense',
  'GET /api/customer-orders',
  'GET /api/customer-orders/session/:token',
  'POST /api/customer-orders',
  'PUT /api/customer-orders/:id',
  'PUT /api/customer-orders/:id/status',
  'GET /api/gaming/devices',
  'GET /api/gaming/sessions',
  'POST /api/gaming/sessions',
  'PUT /api/gaming/sessions/:id',
  'PUT /api/gaming/sessions/:id/tab',
  'PUT /api/orders/:id/kitchen-status',
  'POST /api/devices/register',
  'GET /api/devices',
  'GET /api/notifications',
  'POST /api/notifications',
  'PUT /api/notifications/:id',
  'DELETE /api/notifications',
  'GET /api/notifications/prefs',
  'PUT /api/notifications/prefs',
  'PUT /api/notifications/read-all',
  'GET /api/settings',
  'GET /api/inventory',
  'POST /api/tables',
  'PUT /api/tables/:id',
  'POST /api/tables/transfer',
  'GET /api/tables/floors',
  'POST /api/tables/floors',
  'PUT /api/tables/floors/:id',
  'PUT /api/tables/layout/batch',
  'GET /api/loyalty/rules',
  'GET /api/loyalty/settings',
  'POST /api/loyalty/quote',
  'GET /api/customers/:id/points',
  // Every user manages their own devices; GET /api/push/team stays closed to cashiers.
  'POST /api/push/status',
  'POST /api/push/subscribe',
  'DELETE /api/push/devices/:id',
  'POST /api/push/test',
  'GET /api/push/deliveries/:id',
  'POST /api/push/deliveries/:id/confirm',
]);

function materializePath(p) {
  return p.replace(/:[^/]+/g, 'test-id-1');
}

for (const driver of DRIVERS) {
  test(`[${driver.name}] D2 Auto-RBAC: every Express route enforces 401 (unauthenticated) and 403 (cashier on admin routes)`, async () => {
    const routes = COLLECTED_API_ROUTES;
    assert.ok(routes.length >= 25, `Expected >=25 API routes, got ${routes.length}`);

    const srv = await driver.start();
    try {
      const anon = srv.createClient();
      const cashier = srv.createClient();
      await cashier.loginAs('cashier');

      for (const r of routes) {
        if (r.path.startsWith('/api/platform')) continue;
        const key = `${r.method} ${r.path}`;
        if (PUBLIC_API_ROUTES.has(key)) continue;

        const target = materializePath(r.path);
        const init = {
          method: r.method,
          ...(r.method === 'POST' || r.method === 'PUT' ? { body: {} } : {}),
        };

        const unauthRes = await anon.request(target, init);
        assert.equal(unauthRes.status, 401, `Expected 401 for unauthenticated ${key}, got ${unauthRes.status}`);

        if (!CASHIER_ALLOWED_ROUTES.has(key)) {
          const cashierRes = await cashier.request(target, init);
          assert.equal(cashierRes.status, 403, `Expected 403 for cashier on ${key}, got ${cashierRes.status}`);
        }
      }
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] D2 Auth lifecycle: login, me, password change revokes sessions, lockout, employee disable`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'AdminPass!123' } });
    try {
      const c1 = srv.createClient();
      const c2 = srv.createClient();

      // Login on 2 clients
      const l1 = await c1.login('elmashad', 'AdminPass!123');
      assert.equal(l1.status, 200);
      assert.equal(l1.json.user.role, 'admin');
      assert.equal(l1.json.user.username, 'elmashad');
      assert.equal(JSON.stringify(l1.json).toLowerCase().includes('password'), false);

      const l2 = await c2.login('elmashad', 'AdminPass!123');
      assert.equal(l2.status, 200);

      const me1 = await c1.request('/api/auth/me');
      assert.equal(me1.status, 200);
      assert.equal(me1.json.user.username, 'elmashad');

      // Change password via PUT /api/auth/password -> revokes c2 session
      const pwRes = await c1.request('/api/auth/password', {
        method: 'PUT',
        body: { currentPassword: 'AdminPass!123', newPassword: 'NewAdminPass!456' },
      });
      assert.equal(pwRes.status, 200);

      const me2AfterPw = await c2.request('/api/auth/me');
      assert.equal(me2AfterPw.status, 401, 'old session must be revoked after password change');

      const me1AfterPw = await c1.request('/api/auth/me');
      assert.equal(me1AfterPw.status, 200, 'current client keeps fresh session after password change');

      // Logout revokes c1 session
      const lo = await c1.request('/api/auth/logout', { method: 'POST' });
      assert.equal(lo.status, 200);
      assert.equal((await c1.request('/api/auth/me')).status, 401);

      // Re-login with new password
      assert.equal((await c1.login('elmashad', 'NewAdminPass!456')).status, 200);

      // Lockout after 5 wrong attempts on cashier
      const attacker = srv.createClient();
      for (let i = 0; i < 5; i++) {
        const bad = await attacker.login('mohamed', 'wrong-pass');
        assert.equal(bad.status, 401);
      }
      const locked = await attacker.login('mohamed', 'AdminPass!123');
      assert.equal(locked.status, 429);
      assert.equal(locked.json.code, 'LOCKED');

      // Disabling an employee revokes their active session immediately
      const khaledClient = srv.createClient();
      assert.equal((await khaledClient.login('khaled', 'AdminPass!123')).status, 200);
      assert.equal((await khaledClient.request('/api/auth/me')).status, 200);

      const empRes = await c1.request('/api/employees');
      const khaled = empRes.json.find(e => e.username === 'khaled');
      assert.ok(khaled);
      const disableRes = await c1.request(`/api/employees/${khaled.id}`, {
        method: 'PUT',
        body: { ...khaled, status: 'inactive' },
      });
      assert.equal(disableRes.status, 200);
      assert.equal((await khaledClient.request('/api/auth/me')).status, 401, 'disabled employee session must be revoked');

      // Audit logs recorded login, password_change, employee.update
      const auditRes = await c1.request('/api/audit-logs');
      assert.equal(auditRes.status, 200);
      const actions = new Set(auditRes.json.map(a => a.action));
      assert.ok(actions.has('auth.login'));
      assert.ok(actions.has('auth.password_change'));
      assert.ok(actions.has('employee.update'));
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] D2 Data stripping & security headers: zero password leaks, cashier stripped, 415 non-JSON, no CORS`, async () => {
    const srv = await driver.start();
    try {
      const admin = srv.createClient();
      const cashier = srv.createClient();
      await admin.loginAs('admin');
      await cashier.loginAs('cashier');

      // Check GET endpoints for zero password/passwordHash leaks
      for (const ep of ['/api/employees', '/api/settings', '/api/sync/pull', '/api/auth/me', '/api/menu', '/api/inventory']) {
        const res = await admin.request(ep);
        assert.equal(res.status, 200, `${ep} failed: ${res.status}`);
        const lower = res.text.toLowerCase();
        assert.equal(lower.includes('"password"'), false, `${ep} leaked "password"`);
        assert.equal(lower.includes('"passwordhash"'), false, `${ep} leaked "passwordHash"`);
        assert.equal(lower.includes('"adminpassword"'), false, `${ep} leaked "adminPassword"`);
      }

      // Cashier must not receive cost, costPerUnit, baseSalary, employees, suppliers, purchases, treasury
      const cMenu = await cashier.request('/api/menu');
      assert.equal(cMenu.status, 200);
      assert.ok(cMenu.json.length > 0);
      assert.equal('cost' in cMenu.json[0], false, 'cashier /api/menu must omit cost');

      const cInv = await cashier.request('/api/inventory');
      assert.equal(cInv.status, 200);
      assert.ok(cInv.json.length > 0);
      assert.equal('costPerUnit' in cInv.json[0], false, 'cashier /api/inventory must omit costPerUnit');

      const cSync = await cashier.request('/api/sync/pull');
      assert.equal(cSync.status, 200);
      assert.equal(cSync.json.employees.length, 0);
      assert.equal(cSync.json.suppliers.length, 0);
      assert.equal(cSync.json.purchases.length, 0);
      assert.equal(cSync.json.treasury.length, 0);
      assert.equal('cost' in cSync.json.menuItems[0], false);
      assert.equal('costPerUnit' in cSync.json.inventory[0], false);

      // No wildcard CORS header
      const health = await admin.request('/api/health');
      assert.equal(health.headers.get('access-control-allow-origin'), null);

      // 415 on non-JSON POST
      const badCt = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'username=elmashad',
      });
      assert.equal(badCt.status, 415);
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] D2 Public QR: menu strips cost, server pricing, pending forced, table limit 3, rate limit 10`, async () => {
    const srv = await driver.start();
    try {
      const admin = srv.createClient();
      await admin.loginAs('admin');
      await admin.request('/api/tables', {
        method: 'POST',
        body: { id: 'tbl-qr-1', name: 'T-QR-1', capacity: 4, status: 'available', x: 0, y: 0 },
      });

      const pubMenu = await srv.request('/api/public/menu');
      assert.equal(pubMenu.status, 200);
      assert.ok(pubMenu.json.menuItems.length > 0);
      assert.equal('cost' in pubMenu.json.menuItems[0], false);
      assert.equal('recipe' in pubMenu.json.menuItems[0], false);
      assert.equal('adminPassword' in pubMenu.json.settings, false);

      const token = crypto.randomUUID();
      const order1 = await srv.request('/api/public/orders', {
        method: 'POST',
        body: {
          customerName: 'زائر',
          tableNumber: 'T-QR-1',
          sessionToken: token,
          status: 'completed', // attacker tries to force completed
          items: [{ menuItemId: 'menu-001', quantity: 2, unitPrice: 1, totalItemPrice: 2 }],
          total: 2,
        },
      });
      assert.equal(order1.status, 201);
      assert.equal(order1.json.status, 'pending');
      assert.equal(order1.json.total, 50, 'server must compute 2 * 25 = 50');

      const fetched = await srv.request(`/api/public/orders/${token}`);
      assert.equal(fetched.status, 200);
      assert.equal(fetched.json.id, order1.json.id);

      // Update with matching token works
      const updated = await srv.request(`/api/public/orders/${order1.json.id}`, {
        method: 'PUT',
        body: {
          sessionToken: token,
          items: [{ menuItemId: 'menu-001', quantity: 3 }],
        },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.json.total, 75);

      // Update with wrong token fails 403
      const wrongTok = await srv.request(`/api/public/orders/${order1.json.id}`, {
        method: 'PUT',
        body: { sessionToken: 'wrong-token', items: [{ menuItemId: 'menu-001', quantity: 1 }] },
      });
      assert.equal(wrongTok.status, 403);

      // Invalid table rejected 400
      const badTbl = await srv.request('/api/public/orders', {
        method: 'POST',
        body: { tableNumber: 'NO_SUCH_TABLE', items: [{ menuItemId: 'menu-001', quantity: 1 }] },
      });
      assert.equal(badTbl.status, 400);

      // Max 3 open orders per table -> 4th fails 429
      for (let i = 0; i < 2; i++) {
        const ok = await srv.request('/api/public/orders', {
          method: 'POST',
          body: { tableNumber: 'T-QR-1', sessionToken: crypto.randomUUID(), items: [{ menuItemId: 'menu-001', quantity: 1 }] },
        });
        assert.equal(ok.status, 201);
      }
      const fourth = await srv.request('/api/public/orders', {
        method: 'POST',
        body: { tableNumber: 'T-QR-1', sessionToken: crypto.randomUUID(), items: [{ menuItemId: 'menu-001', quantity: 1 }] },
      });
      assert.equal(fourth.status, 429);
      assert.equal(fourth.json.code, 'TABLE_ORDER_LIMIT');

      // Rate limit: 10 requests per 10 minutes per customer session/table
      let hitRateLimit = false;
      const rateSession = crypto.randomUUID();
      for (let i = 0; i < 12; i++) {
        const res = await srv.request('/api/public/orders', {
          method: 'POST',
          body: { sessionToken: rateSession, items: [{ menuItemId: 'menu-001', quantity: 1 }] },
        });
        if (res.status === 429 && res.json?.code === 'RATE_LIMIT') {
          hitRateLimit = true;
          break;
        }
      }
      assert.equal(hitRateLimit, true, 'must hit 429 RATE_LIMIT after 10 public order writes in 10 minutes');
    } finally {
      await srv.stop();
    }
  });
}

test('[SQLite] D2 legacy copy migration hashes passwords and clears plaintext from app_settings and employees', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-d2-data-'));
  const copyDb = path.join(tmpDir, 'copy.db');
  createLegacyFixtureDb(copyDb);

  const rawDb = new DatabaseSync(copyDb);
  const settingsRow = rawDb.prepare('SELECT data FROM app_settings WHERE id=1').get();
  const parsed = JSON.parse(settingsRow.data);
  const adminUser = parsed.adminUsername || 'elmashad';
  const adminPass = parsed.adminPassword;
  const empRow = rawDb.prepare("SELECT username, password FROM employees WHERE username IS NOT NULL AND password IS NOT NULL LIMIT 1").get();
  rawDb.close();
  assert.ok(adminPass, 'legacy .data must have adminPassword before migration');

  const srv = await startTestServer({ seedDbPath: copyDb });
  try {
    const admin = srv.createClient();
    const l1 = await admin.login(adminUser, adminPass);
    assert.equal(l1.status, 200);
    assert.equal(l1.json.user.role, 'admin');

    if (empRow) {
      const emp = srv.createClient();
      const l2 = await emp.login(empRow.username, empRow.password);
      assert.equal(l2.status, 200);
    }

    const settingsAfter = await admin.request('/api/settings');
    assert.equal(settingsAfter.status, 200);
    assert.equal('adminPassword' in settingsAfter.json, false);

    // Check underlying SQLite copy no longer has plaintext passwords
    const verifyDb = new DatabaseSync(srv.dbPath);
    const sAfter = JSON.parse(verifyDb.prepare('SELECT data FROM app_settings WHERE id=1').get().data);
    assert.equal('adminPassword' in sAfter, false);
    const empWithPass = verifyDb.prepare('SELECT COUNT(*) AS cnt FROM employees WHERE password IS NOT NULL').get();
    assert.equal(empWithPass.cnt, 0);
    const usersCount = verifyDb.prepare("SELECT COUNT(*) AS cnt FROM app_users WHERE password_hash LIKE 'scrypt$%'").get();
    assert.ok(usersCount.cnt >= 5);
    verifyDb.close();
  } finally {
    await srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
