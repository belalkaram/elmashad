// POST /api/batch must return exactly what the individual GET endpoints return (same bodies, same
// 200/403 statuses per role), in far fewer queries, and must refuse anything it does not whitelist.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dbFile = path.join(os.tmpdir(), `boot-batch-${process.pid}-${Date.now()}.db`);
process.env.NEON_DATABASE_URL = '';
process.env.DATABASE_URL = '';
process.env.LOCAL_DB_PATH = dbFile;
process.env.SKIP_LISTEN = '1';

const PATHS = ['/categories', '/menu', '/orders', '/warehouses', '/inventory', '/stock-movements', '/customers',
  '/suppliers', '/purchases', '/treasury', '/employees', '/attendance', '/loans', '/shifts', '/settings', '/tables',
  '/tables/floors', '/notifications', '/gaming/devices', '/gaming/sessions', '/customer-orders', '/devices', '/auth/me'];

test('batch endpoint matches individual endpoints for admin and cashier', async () => {
  const dbm = require(path.join(root, 'server/db.js'));
  const app = require(path.join(root, 'server/index.js'));
  await app.initDB();
  const { hashPassword } = require(path.join(root, 'server/lib/authCore.js'));
  await dbm.query("UPDATE app_users SET password_hash=$1 WHERE id='usr-owner'", [await hashPassword('Batch-Admin-1')]);
  await dbm.query("INSERT INTO app_users (id, username, name, role, password_hash, is_active) VALUES ('usr-bc','bcash','Cashier','cashier',$1,TRUE)", [await hashPassword('Batch-Cash-1')]);

  const server = http.createServer(app).listen(0);
  await new Promise(r => server.once('listening', r));
  const port = server.address().port;
  const call = (method, p, body, cookie) => new Promise(resolve => {
    const r = http.request({ port, path: p, method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } }, resp => {
      let b = ''; resp.on('data', d => { b += d; });
      resp.on('end', () => { let j = b; try { j = JSON.parse(b); } catch { /* text */ } resolve({ status: resp.statusCode, body: j, setCookie: resp.headers['set-cookie'] }); });
    });
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
  const signIn = async (u, p) => {
    const r = await call('POST', '/api/auth/login', { username: u, password: p });
    return (r.setCookie || []).map(c => c.split(';')[0]).join('; ');
  };

  try {
    for (const [who, user, pass] of [['admin', 'elmashad', 'Batch-Admin-1'], ['cashier', 'bcash', 'Batch-Cash-1']]) {
      const cookie = await signIn(user, pass);
      assert.ok(cookie, `${who} could not sign in`);
      const batch = await call('POST', '/api/batch', { paths: PATHS }, cookie);
      assert.equal(batch.status, 200);
      for (const p of PATHS) {
        const single = await call('GET', `/api${p}`, null, cookie);
        assert.equal(batch.body.results[p].status, single.status, `${who} ${p} status`);
        assert.deepEqual(batch.body.results[p].body, single.body, `${who} ${p} body`);
      }
    }
    const cookie = await signIn('elmashad', 'Batch-Admin-1');
    assert.equal((await call('POST', '/api/batch', { paths: ['/categories', '/audit-logs'] }, cookie)).status, 422, 'non-whitelisted path');
    assert.equal((await call('POST', '/api/batch', { paths: ['/batch'] }, cookie)).status, 422, 'no nesting');
    assert.equal((await call('POST', '/api/batch', { paths: [] }, cookie)).status, 422, 'empty list');
    assert.equal((await call('POST', '/api/batch', { paths: ['/categories'] })).status, 401, 'needs a session');
  } finally {
    server.close();
    try { fs.unlinkSync(dbFile); } catch { /* ignore */ }
  }
});
