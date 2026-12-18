// Super admin API (/api/platform). Everything below `requireSuperAdmin` needs a super admin session.
const router = require('express').Router();
const { query } = require('../db');
const { loadCore, readConfig, writeConfig, audit } = require('../platform/store');
const auth = require('../platform/auth');

const { HttpError } = auth;
const wrap = fn => async (req, res, next) => {
  try { res.json(await fn(req, res) ?? { ok: true }); } catch (e) { next(e); }
};
const count = async (table, where = '', params = []) =>
  Number((await query(`SELECT COUNT(*) FROM ${table} ${where}`, params)).rows[0].count);

// Cookies are SameSite=Strict; requiring JSON also rules out cross-site form posts.
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && !req.is('application/json')) return next(new HttpError(415, 'JSON_ONLY', 'طلب غير صالح'));
  next();
});

// ── Session ──────────────────────────────────────────────
router.post('/login', wrap(async (req, res) => {
  const admin = await auth.login(req, res);
  await audit(admin.name, 'login');
  return { name: admin.name, email: admin.email };
}));
router.post('/logout', wrap(async (req, res) => { await auth.logout(req, res); }));

router.use(auth.requireSuperAdmin);

router.get('/me', wrap(req => ({ name: req.superAdmin.name, email: req.superAdmin.email })));

router.put('/me/password', wrap(async (req, res) => {
  const { current, next: nextPassword } = req.body ?? {};
  if (!await auth.verifyPassword(String(current ?? ''), req.superAdmin.password_hash)) {
    throw new HttpError(422, 'INVALID', 'راجع البيانات المكتوبة', { current: 'كلمة المرور الحالية غير صحيحة' });
  }
  const problem = auth.passwordProblem(nextPassword);
  if (problem) throw new HttpError(422, 'INVALID', 'راجع البيانات المكتوبة', { next: problem });
  await query('UPDATE platform_admins SET password_hash=$2 WHERE id=$1', [req.superAdmin.id, await auth.hashPassword(nextPassword)]);
  await auth.endSessions(req.superAdmin.id);
  await auth.startSession(req, res, req.superAdmin.id);
  await audit(req.superAdmin.name, 'password.change');
}));

// ── Overview ─────────────────────────────────────────────
const liveUsage = async () => {
  const [playstation, billiard, openShifts, pendingQr] = await Promise.all([
    count('gaming_sessions', 'WHERE status=$1 AND device_type=$2', ['active', 'playstation']),
    count('gaming_sessions', 'WHERE status=$1 AND device_type=$2', ['active', 'billiard']),
    count('shifts', 'WHERE status=$1', ['open']),
    count('customer_orders', 'WHERE status IN ($1,$2)', ['pending', 'accepted']),
  ]);
  return { playstation, billiard, openShifts, pendingQr };
};

const readSettings = async () => (await query('SELECT data FROM app_settings WHERE id=1')).rows[0]?.data ?? {};

router.get('/overview', wrap(async () => {
  const names = ['orders', 'menu_items', 'customers', 'suppliers', 'inventory_items', 'employees', 'tables', 'gaming_devices'];
  const [state, live, settings, ...totals] = await Promise.all([
    readConfig({ fresh: true }), liveUsage(), readSettings(), ...names.map(n => count(n)),
  ]);
  return {
    ...state,
    live,
    usage: Object.fromEntries(names.map((n, i) => [n, totals[i]])),
    store: {
      nameAr: settings.restaurantNameAr ?? '', nameEn: settings.restaurantNameEn ?? '', branchNameAr: settings.branchNameAr ?? '',
      phone: settings.phone ?? '', ownerUsername: settings.adminUsername ?? '',
    },
  };
}));

// ── Modules, layout and status ───────────────────────────
async function saveConfig(req, action, details, change) {
  const current = await readConfig({ fresh: true });
  if (Number(req.body?.version) !== current.version) {
    throw new HttpError(409, 'CONFLICT', 'فيه تعديل اتحفظ من مكان تاني. حدّث الصفحة وجرّب تاني.');
  }
  const saved = await writeConfig({ ...current.config, ...await change(current.config) }, current.version);
  if (!saved) throw new HttpError(409, 'CONFLICT', 'فيه تعديل اتحفظ من مكان تاني. حدّث الصفحة وجرّب تاني.');
  await audit(req.superAdmin.name, action, details);
  return saved;
}

router.put('/features', wrap(async req => {
  const { analyzeChanges } = await loadCore();
  const changes = Array.isArray(req.body?.changes) ? req.body.changes.map(c => ({ key: String(c?.key), enabled: c?.enabled })) : [];
  if (!changes.length || changes.length > 200) throw new HttpError(422, 'INVALID', 'مفيش تغييرات للحفظ');
  return saveConfig(req, 'features.update', { changes }, config => {
    const analysis = analyzeChanges(config, changes);
    if (!analysis.ok) throw new HttpError(422, 'BLOCKED', analysis.blocked[0].impactAr);
    if (analysis.cascades.length && req.body.acceptCascades !== true) {
      throw new HttpError(409, 'CASCADES', 'التغيير ده هيأثر على أقسام تانية. راجعها ووافق عليها الأول.');
    }
    return { overrides: analysis.overrides };
  });
}));

router.put('/layout', wrap(async req => {
  const { sanitizeLayout } = await loadCore();
  let layout;
  try { layout = sanitizeLayout(req.body); } catch (e) { throw new HttpError(422, 'INVALID', e.message); }
  return saveConfig(req, 'layout.update', { pages: Object.keys(layout.pages), groups: Object.keys(layout.groups) }, () => layout);
}));

router.put('/status', wrap(async req => {
  const { STORE_STATUSES } = await loadCore();
  const { status } = req.body ?? {};
  const statusMessage = String(req.body?.statusMessage ?? '').trim().slice(0, 200);
  if (!STORE_STATUSES.includes(status)) throw new HttpError(422, 'INVALID', 'حالة غير معروفة');
  let trialEndsAt = null;
  if (status === 'trial') {
    const end = new Date(req.body.trialEndsAt);
    if (Number.isNaN(end.getTime()) || end <= new Date()) {
      throw new HttpError(422, 'INVALID', 'راجع البيانات المكتوبة', { trialEndsAt: 'اختار تاريخ نهاية في المستقبل' });
    }
    trialEndsAt = end.toISOString();
  }
  return saveConfig(req, 'status.update', { status, trialEndsAt }, () => ({ status, statusMessage, trialEndsAt }));
}));

// ── Store profile and owner account ──────────────────────
router.put('/store', wrap(async req => {
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const b = req.body ?? {};
  const fields = {};
  const patch = {
    restaurantNameAr: text(b.nameAr, 80), restaurantNameEn: text(b.nameEn, 80), branchNameAr: text(b.branchNameAr, 80),
    phone: text(b.phone, 40), adminUsername: text(b.ownerUsername, 32),
  };
  if (patch.restaurantNameAr.length < 2) fields.nameAr = 'اسم المحل مطلوب';
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/i.test(patch.adminUsername)) fields.ownerUsername = 'من 3 إلى 32 حرف إنجليزي أو رقم';
  let newOwnerPassword = null;
  if (b.ownerPassword) {
    const problem = auth.passwordProblem(b.ownerPassword);
    if (problem) fields.ownerPassword = problem;
    // The cafe login trims what the user types, so a padded password could never match.
    else if (b.ownerPassword !== b.ownerPassword.trim()) fields.ownerPassword = 'من غير مسافات في الأول أو الآخر';
    else newOwnerPassword = b.ownerPassword;
  }
  if (Object.keys(fields).length) throw new HttpError(422, 'INVALID', 'راجع البيانات المكتوبة', fields);
  const existing = await readSettings();
  const data = { ...existing, ...patch };
  delete data.adminPassword;
  await query('INSERT INTO app_settings (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data=$1, updated_at=NOW()', [JSON.stringify(data)]);
  const { updateOwnerAccount } = require('../lib/userAuth');
  await updateOwnerAccount({ username: patch.adminUsername, password: newOwnerPassword, name: patch.restaurantNameAr });
  await audit(req.superAdmin.name, 'store.update', { passwordChanged: Boolean(newOwnerPassword) });
}));

const BACKUP_TABLES = [
  'app_settings', 'categories', 'menu_items', 'orders', 'customer_orders', 'customers', 'suppliers', 'warehouses', 'inventory_items',
  'stock_movements', 'purchases', 'treasury_transactions', 'cash_movements', 'party_ledger', 'audit_log',
  'employees', 'attendance_records', 'loans', 'shifts', 'tables',
  'gaming_devices', 'gaming_sessions', 'pos_devices', 'platform_config',
];
router.get('/backup', wrap(async (req, res) => {
  const tables = {};
  for (const t of BACKUP_TABLES) tables[t] = (await query(`SELECT * FROM ${t}`)).rows;
  tables.app_users = (await query('SELECT id, username, name, role, employee_id, is_active, last_login_at, created_at FROM app_users ORDER BY id')).rows;
  await audit(req.superAdmin.name, 'backup.download');
  const createdAt = new Date().toISOString();
  res.setHeader('Content-Disposition', `attachment; filename="elmashad-backup-${createdAt.slice(0, 10)}.json"`);
  return { app: 'elmashad', createdAt, tables };
}));

// ── Super admins ─────────────────────────────────────────
router.get('/admins', wrap(async () => (await query('SELECT * FROM platform_admins ORDER BY created_at')).rows.map(a => ({
  id: a.id, email: a.email, name: a.name, isActive: a.is_active, lastLoginAt: a.last_login_at, createdAt: a.created_at,
  locked: Boolean(a.locked_until) && new Date(a.locked_until) > new Date(),
}))));

router.post('/admins', wrap(async req => {
  const admin = await auth.createAdmin(req.body ?? {});
  await audit(req.superAdmin.name, 'admin.create', { email: admin.email });
  return admin;
}));

router.put('/admins/:id', wrap(async req => {
  const { isActive } = req.body ?? {};
  if (typeof isActive !== 'boolean') throw new HttpError(422, 'INVALID', 'قيمة غير صالحة');
  // Nobody can disable themselves, so at least one active super admin always remains.
  if (req.params.id === req.superAdmin.id) throw new HttpError(403, 'SELF', 'مينفعش توقف حسابك بنفسك');
  const { rows } = await query('UPDATE platform_admins SET is_active=$2, failed_attempts=0, locked_until=NULL WHERE id=$1 RETURNING email', [req.params.id, isActive]);
  if (!rows.length) throw new HttpError(404, 'NOT_FOUND', 'المشرف غير موجود');
  if (!isActive) await auth.endSessions(req.params.id);
  await audit(req.superAdmin.name, isActive ? 'admin.enable' : 'admin.disable', { email: rows[0].email });
}));

// ── Audit ────────────────────────────────────────────────
router.get('/audit', wrap(async () =>
  (await query('SELECT * FROM platform_audit ORDER BY created_at DESC LIMIT 200')).rows.map(r => ({
    id: r.id, adminName: r.admin_name, action: r.action, details: r.details, createdAt: r.created_at,
  }))));

module.exports = router;
