// POST /api/batch  { paths: ['/categories', '/menu', ...] }
// Runs several GET requests inside ONE function invocation and returns { results: { [path]: { status, body } } }.
// Used to load the whole app after sign-in in one round trip instead of ~24 separate requests, each of which
// used to pay for its own cold start, session lookup and connection. Sub-requests go through the normal
// middleware stack (feature guard, RBAC) so every resource is authorised exactly as when requested alone;
// only the session lookup is reused from the parent request.
const router = require('express').Router();
const { IncomingMessage, ServerResponse } = require('http');
const { HttpError } = require('../lib/authCore');

// Read-only endpoints the client loads on start-up. Anything else is rejected.
const ALLOWED = new Set([
  '/categories', '/menu', '/orders', '/warehouses', '/inventory', '/stock-movements', '/customers',
  '/suppliers', '/purchases', '/treasury', '/employees', '/attendance', '/loans', '/shifts', '/settings',
  '/tables', '/tables/floors', '/notifications', '/gaming/devices', '/gaming/sessions', '/customer-orders',
  '/devices', '/auth/me',
]);
const MAX_PATHS = 40;

function dispatch(app, parent, path) {
  return new Promise(resolve => {
    const sub = new IncomingMessage(parent.socket);
    sub.method = 'GET';
    sub.url = `/api${path}`;
    sub.headers = { cookie: parent.headers.cookie || '', host: parent.headers.host || 'localhost', 'user-agent': parent.headers['user-agent'] || '' };
    sub._batchUser = parent.user; // server-set, cannot come from the client
    const out = new ServerResponse(sub);
    const chunks = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const text = Buffer.concat(chunks).toString('utf8');
      let body = text;
      try { body = text ? JSON.parse(text) : null; } catch { /* keep text */ }
      resolve({ status: out.statusCode, body });
    };
    out.write = (chunk, enc) => { if (chunk != null) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof enc === 'string' ? enc : 'utf8')); return true; };
    out.end = (chunk, enc) => { if (typeof chunk !== 'function' && chunk != null) out.write(chunk, enc); finish(); return out; };
    app.handle(sub, out, err => {
      if (done) return;
      const status = err?.status || 404;
      resolve({ status, body: { ok: false, error: err?.message || 'Not found' } });
      done = true;
    });
  });
}

router.post('/', async (req, res, next) => {
  try {
    const paths = req.body?.paths;
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > MAX_PATHS) {
      throw new HttpError(422, 'VALIDATION', 'paths مطلوبة');
    }
    const clean = [...new Set(paths.map(String))];
    const bad = clean.find(p => !ALLOWED.has(p));
    if (bad) throw new HttpError(422, 'VALIDATION', `مسار غير مسموح: ${bad}`);
    const entries = await Promise.all(clean.map(async p => [p, await dispatch(req.app, req, p)]));
    res.json({ results: Object.fromEntries(entries) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
