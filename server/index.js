require('dotenv').config();
const express = require('express');
const { query } = require('./db');
const fs = require('fs');
const path = require('path');

const app = express();

// Enforce application/json on /api write requests that carry a body
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const len = Number(req.headers['content-length'] || 0);
    const hasBody = len > 0 || Boolean(req.headers['transfer-encoding']);
    if (hasBody && !req.is('application/json')) {
      return res.status(415).json({ ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', error: 'Content-Type must be application/json' });
    }
  }
  next();
});
app.use(express.json({ limit: '10mb' }));

// ── Super admin, module control & user auth/RBAC ─────────
const { publicFeatures, featureGuard } = require('./platform/guard');
const { requireUser, enforceRbac } = require('./lib/rbac');
const { ensureUserAuthSchema } = require('./lib/userAuth');
const authRoutes = require('./routes/auth');

app.use('/api/platform', require('./routes/platform'));
app.get('/api/features', publicFeatures);
app.use('/api', requireUser);
app.use('/api', featureGuard);
app.use('/api', enforceRbac);

// ── Routes ──────────────────────────────────────────────
app.use('/api/batch', require('./routes/batch'));
app.use('/api/auth', authRoutes.router);
app.use('/api/roles', require('./routes/roles'));
app.use('/api/audit-logs', authRoutes.auditRouter);
app.use('/api/public', require('./routes/public'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/menu', require('./routes/menu'));
const ordersRouter = require('./routes/orders');
app.use('/api/orders', ordersRouter);
app.use('/api/sales', require('./routes/sales'));
app.use('/api/cash', require('./routes/cash'));
app.use('/api/warehouses', require('./routes/warehouses'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/stock-movements', require('./routes/stockMovements'));
app.use('/api/stock', require('./routes/stock'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/suppliers', require('./routes/suppliers'));
app.use('/api/purchases', require('./routes/purchases'));
app.use('/api/treasury', require('./routes/treasury'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/loans', require('./routes/loans'));
app.use('/api/shifts', require('./routes/shifts'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/push', require('./routes/push'));
app.use('/api/tables', require('./routes/tables'));
app.use('/api/gaming', require('./routes/gaming'));
app.use('/api/devices', require('./routes/devices'));
app.use('/api/sync', require('./routes/syncRoute'));
app.use('/api/customer-orders', require('./routes/customerOrders'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/loyalty', require('./routes/loyalty'));

// ── Health ───────────────────────────────────────────────
app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API endpoint not found' });
});

app.use((err, _req, res, _next) => {
  // Expected refusals from the super admin area carry their own status and message.
  if (err.status && err.code) {
    return res.status(err.status).json({ ok: false, code: err.code, error: err.message, fields: err.fields });
  }
  console.error('API error:', err);
  res.status(500).json({ ok: false, error: err.message || 'Database/API error' });
});

// ── Init DB ──────────────────────────────────────────────
async function initDB() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  const statements = schema
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0);
  for (const stmt of statements) {
    await query(stmt);
  }
  await ordersRouter.ensureOrdersSchema();
  console.log('✅ Database schema initialized');

  // Seed if empty
  const { rows } = await query('SELECT COUNT(*) FROM categories');
  if (parseInt(rows[0].count) === 0) {
    await require('./seed').seedDatabase();
    console.log('✅ Database seeded with initial data');
  }
  await ensureUserAuthSchema();
  await require('./lib/d4Schema').ensureD4Schema();
}

const PORT = process.env.SERVER_PORT || 3001;

if (process.env.SKIP_LISTEN !== '1' && (process.env.NODE_ENV !== 'production' || process.env.VERCEL !== '1')) {
  app.listen(PORT, '0.0.0.0', async () => {
    console.log(`🚀 API server running on port ${PORT}`);
    try {
      await initDB();
    } catch (err) {
      console.error('❌ DB init failed:', err.message);
    }
  });
}

// Exposed so CLI scripts (npm run set-admin) can create the schema on a fresh database.
app.initDB = initDB;

module.exports = app;
