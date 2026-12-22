const crypto = require('crypto');
const { query, withTransaction } = require('../db');
const {
  HttpError,
  hashPassword,
  verifyPassword,
  passwordProblem,
  sha256,
  readCookie: readNamedCookie,
  setCookie: setNamedCookie,
  DUMMY_HASH,
  MAX_ATTEMPTS,
  LOCK_MINUTES,
} = require('./authCore');

const {
  SYSTEM_ROLES,
  normalizeRoleSlug,
  compilePermissions,
  shouldHideCosts,
  isOwnShiftOnly,
} = require('../../core/permissions.mjs');

const SESSION_COOKIE = 'elmashad_session';
const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 3600 * 1000;
const SLIDING_REFRESH_MS = (SESSION_DAYS - 1) * 24 * 3600 * 1000;

const readSessionCookie = req => readNamedCookie(req, SESSION_COOKIE);
/** Identifies the session of an authenticated request (what app_sessions.token_hash stores). */
const currentSessionHash = req => sha256(readSessionCookie(req));
const setSessionCookie = (req, res, value, maxAgeSeconds) =>
  setNamedCookie(req, res, SESSION_COOKIE, value, maxAgeSeconds, '/api');

const effectiveRole = role => normalizeRoleSlug(role);

function parseJsonField(val, fallback) {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return fallback;
}

async function resolveRoleMeta(roleSlug) {
  const slug = normalizeRoleSlug(roleSlug);
  const { rows } = await query('SELECT * FROM app_roles WHERE slug=$1', [slug]);
  return buildRoleMeta(slug, rows[0]);
}

// Pure part of resolveRoleMeta: `r` is an app_roles row (or undefined -> built-in defaults).
function buildRoleMeta(slug, r) {
  const fallback = SYSTEM_ROLES[slug] || SYSTEM_ROLES.cashier;
  const def = r ? {
    slug: r.slug,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    isSystem: Boolean(r.is_system),
    superuser: Boolean(r.superuser),
    homePath: r.home_path || fallback.homePath || '/',
    grants: parseJsonField(r.grants_json, fallback.grants || []),
    fieldRules: parseJsonField(r.field_rules_json, fallback.fieldRules || []),
    isCustomized: Boolean(r.is_customized),
  } : { ...fallback, isCustomized: false };

  const permissions = compilePermissions([def]);
  return {
    role: def.slug,
    roleNameAr: def.nameAr,
    roleNameEn: def.nameEn,
    homePath: def.homePath || '/',
    permissions,
    hideCosts: shouldHideCosts(permissions),
    ownShiftOnly: isOwnShiftOnly(permissions),
    isCustomizedRole: Boolean(def.isCustomized),
  };
}

const toPublicUser = (row, roleMeta = null) => ({
  id: row.id,
  username: row.username,
  name: row.name,
  role: roleMeta?.role || effectiveRole(row.role),
  roleNameAr: roleMeta?.roleNameAr || SYSTEM_ROLES[effectiveRole(row.role)]?.nameAr || row.role,
  roleNameEn: roleMeta?.roleNameEn || SYSTEM_ROLES[effectiveRole(row.role)]?.nameEn || row.role,
  homePath: roleMeta?.homePath || '/',
  employeeId: row.employee_id || null,
  permissions: roleMeta?.permissions || compilePermissions([SYSTEM_ROLES[effectiveRole(row.role)] || SYSTEM_ROLES.cashier]),
  hideCosts: roleMeta?.hideCosts ?? false,
  ownShiftOnly: roleMeta?.ownShiftOnly ?? false,
  isCustomizedRole: roleMeta?.isCustomizedRole ?? false,
});

let schemaReadyPromise = null;

async function ensureUserAuthSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS app_users (
          id VARCHAR(100) PRIMARY KEY,
          username VARCHAR(80) UNIQUE NOT NULL,
          name VARCHAR(150) NOT NULL,
          role VARCHAR(30) NOT NULL,
          password_hash TEXT NOT NULL,
          employee_id VARCHAR(100),
          is_active BOOLEAN DEFAULT TRUE,
          failed_attempts INTEGER DEFAULT 0,
          locked_until TIMESTAMPTZ,
          last_login_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS app_sessions (
          token_hash VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(100) NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          last_seen_at TIMESTAMPTZ DEFAULT NOW(),
          user_agent TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS audit_log (
          id VARCHAR(100) PRIMARY KEY,
          user_id VARCHAR(100),
          username VARCHAR(80),
          role VARCHAR(30),
          action VARCHAR(80) NOT NULL,
          entity_type VARCHAR(60),
          entity_id VARCHAR(100),
          before_state JSONB,
          after_state JSONB,
          reason TEXT,
          details JSONB,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS app_roles (
          slug VARCHAR(50) PRIMARY KEY,
          name_ar VARCHAR(100) NOT NULL,
          name_en VARCHAR(100) NOT NULL,
          is_system BOOLEAN DEFAULT FALSE,
          superuser BOOLEAN DEFAULT FALSE,
          grants_json TEXT NOT NULL,
          field_rules_json TEXT NOT NULL,
          home_path VARCHAR(120) DEFAULT '/',
          is_customized BOOLEAN DEFAULT FALSE,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      for (const def of Object.values(SYSTEM_ROLES)) {
        await query(
          `INSERT INTO app_roles (slug, name_ar, name_en, is_system, superuser, grants_json, field_rules_json, home_path, is_customized)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false)
           ON CONFLICT (slug) DO NOTHING`,
          [
            def.slug,
            def.nameAr,
            def.nameEn,
            true,
            Boolean(def.superuser),
            JSON.stringify(def.grants || []),
            JSON.stringify(def.fieldRules || []),
            def.homePath || '/',
          ]
        );
      }
      await migrateLegacyUsers();
      // Restore distinct employee roles on app_users if previously collapsed to 'admin' or 'cashier'
      const { rows: empUsers } = await query(
        `SELECT u.id, u.role AS user_role, e.role AS emp_role
         FROM app_users u
         JOIN employees e ON e.id = u.employee_id
         WHERE u.id <> 'usr-owner' AND e.role IS NOT NULL`
      );
      for (const eu of empUsers) {
        const targetRole = normalizeRoleSlug(eu.emp_role);
        if (eu.user_role !== targetRole && (eu.user_role === 'admin' || eu.user_role === 'cashier')) {
          await query('UPDATE app_users SET role=$2, updated_at=NOW() WHERE id=$1', [eu.id, targetRole]);
        }
      }
    })().catch(err => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

function resetUserAuthCache() {
  schemaReadyPromise = null;
}

function initialPasswordFallback() {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_ADMIN_PASSWORD) {
    return process.env.TEST_ADMIN_PASSWORD;
  }
  return crypto.randomBytes(12).toString('base64url');
}

async function migrateLegacyUsers() {
  await withTransaction(async tx => {
    const existing = await tx.query('SELECT COUNT(*) AS count FROM app_users');
    if (Number(existing.rows[0]?.count || 0) > 0) return;

    const settingsRes = await tx.query('SELECT data FROM app_settings WHERE id=1');
    const rawSettings = settingsRes.rows[0]?.data;
    const settings = typeof rawSettings === 'string'
      ? JSON.parse(rawSettings || '{}')
      : (rawSettings || {});

    const adminUsername = String(settings.adminUsername || 'elmashad').trim().toLowerCase() || 'elmashad';
    const legacyAdminPass = typeof settings.adminPassword === 'string' && settings.adminPassword.length > 0
      ? settings.adminPassword
      : null;
    const adminPassword = legacyAdminPass || initialPasswordFallback();
    if (!legacyAdminPass && process.env.NODE_ENV !== 'test') {
      console.log(`[AUTH] Generated initial admin password for "${adminUsername}": ${adminPassword}`);
    }

    const adminHash = await hashPassword(adminPassword);
    await tx.query(
      `INSERT INTO app_users (id, username, name, role, password_hash, employee_id, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (username) DO NOTHING`,
      ['usr-owner', adminUsername, settings.restaurantNameAr || 'المدير', 'admin', adminHash, null, true]
    );

    if (Object.prototype.hasOwnProperty.call(settings, 'adminPassword')) {
      const cleaned = { ...settings };
      delete cleaned.adminPassword;
      await tx.query(
        'UPDATE app_settings SET data=$1, updated_at=NOW() WHERE id=1',
        [JSON.stringify(cleaned)]
      );
    }

    const seenUsernames = new Set([adminUsername]);
    const duplicateWarnings = [];

    const empRes = await tx.query('SELECT * FROM employees ORDER BY id');
    for (const emp of empRes.rows) {
      const uname = String(emp.username || '').trim().toLowerCase();
      if (!uname) continue;
      if (seenUsernames.has(uname)) {
        duplicateWarnings.push({
          employeeId: emp.id,
          name: emp.name_ar || emp.name_en || uname,
          username: uname,
          reason: 'duplicate_username',
        });
        await writeAudit(
          tx,
          { id: 'system', username: 'system', role: 'admin' },
          'auth.migration_duplicate_username',
          'employee',
          emp.id,
          { username: uname, name: emp.name_ar || emp.name_en || '' },
          { reason: 'duplicate_username' }
        );
        continue;
      }
      seenUsernames.add(uname);
      const empPass = typeof emp.password === 'string' && emp.password.length > 0
        ? emp.password
        : initialPasswordFallback();
      const empHash = await hashPassword(empPass);
      const role = effectiveRole(emp.role);
      const active = emp.status !== 'inactive';
      await tx.query(
        `INSERT INTO app_users (id, username, name, role, password_hash, employee_id, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (username) DO NOTHING`,
        [`usr-${emp.id}`, uname, emp.name_ar || emp.name_en || uname, role, empHash, emp.id, active]
      );
    }
    if (duplicateWarnings.length > 0) {
      const latestSettings = await tx.query('SELECT data FROM app_settings WHERE id=1');
      const curRaw = latestSettings.rows[0]?.data;
      const cur = typeof curRaw === 'string' ? JSON.parse(curRaw || '{}') : (curRaw || {});
      cur.migrationWarnings = [...(cur.migrationWarnings || []), ...duplicateWarnings];
      await tx.query(
        'INSERT INTO app_settings (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data=$1, updated_at=NOW()',
        [JSON.stringify(cur)]
      );
    }
    await tx.query('UPDATE employees SET password=NULL WHERE password IS NOT NULL');
  });
}

async function writeAudit(txOrNull, user, action, entityType = null, entityId = null, details = {}, extra = {}) {
  const exec = txOrNull?.query ? txOrNull.query.bind(txOrNull) : query;
  const beforeState = extra?.before !== undefined ? JSON.stringify(extra.before) : null;
  const afterState = extra?.after !== undefined ? JSON.stringify(extra.after) : null;
  const reason = extra?.reason ? String(extra.reason) : null;
  await exec(
    `INSERT INTO audit_log (id, user_id, username, role, action, entity_type, entity_id, before_state, after_state, reason, details)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      crypto.randomUUID(),
      user?.id || null,
      user?.username || null,
      user?.role || null,
      action,
      entityType,
      entityId,
      beforeState,
      afterState,
      reason,
      JSON.stringify(details || {}),
    ]
  );
}

async function startUserSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MS).toISOString();
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
  await query(
    'INSERT INTO app_sessions (token_hash, user_id, expires_at, last_seen_at, user_agent) VALUES ($1,$2,$3,$4,$5)',
    [sha256(token), userId, expiresAt, now.toISOString(), userAgent]
  );
  setSessionCookie(req, res, token, SESSION_DAYS * 24 * 3600);
  return expiresAt;
}

async function endUserSessions(userId, txOrNull = null) {
  const exec = txOrNull?.query ? txOrNull.query.bind(txOrNull) : query;
  await exec('DELETE FROM app_sessions WHERE user_id=$1', [userId]);
}

async function loginUser(req, res) {
  await ensureUserAuthSchema();
  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!username || !password) {
    throw new HttpError(401, 'BAD_LOGIN', 'اسم المستخدم أو كلمة المرور غير صحيحة');
  }

  const { rows } = await query('SELECT * FROM app_users WHERE username=$1', [username]);
  const user = rows[0];

  if (user?.locked_until && new Date(user.locked_until) > new Date()) {
    throw new HttpError(429, 'LOCKED', `محاولات كتير غلط. جرّب تاني بعد ${LOCK_MINUTES} دقيقة.`);
  }

  const ok = await verifyPassword(password, user?.password_hash ?? await DUMMY_HASH);
  if (!user || !ok || !user.is_active) {
    if (user && !ok) {
      const { rows: [{ failed_attempts: failed }] } = await query(
        'UPDATE app_users SET failed_attempts=failed_attempts+1 WHERE id=$1 RETURNING failed_attempts',
        [user.id]
      );
      if (Number(failed) >= MAX_ATTEMPTS) {
        await query(
          'UPDATE app_users SET failed_attempts=0, locked_until=$2 WHERE id=$1',
          [user.id, new Date(Date.now() + LOCK_MINUTES * 60000).toISOString()]
        );
      }
    }
    throw new HttpError(401, 'BAD_LOGIN', 'اسم المستخدم أو كلمة المرور غير صحيحة');
  }

  const now = new Date().toISOString();
  await query('UPDATE app_users SET failed_attempts=0, locked_until=NULL, last_login_at=$2, updated_at=NOW() WHERE id=$1', [user.id, now]);
  await query('DELETE FROM app_sessions WHERE expires_at < $1', [now]);
  await startUserSession(req, res, user.id);

  const roleMeta = await resolveRoleMeta(user.role);
  const publicUser = toPublicUser(user, roleMeta);
  await writeAudit(null, publicUser, 'auth.login', 'user', user.id, { username: user.username });
  return publicUser;
}

async function logoutUser(req, res) {
  await ensureUserAuthSchema();
  const token = readSessionCookie(req);
  let user = null;
  if (token) {
    const hash = sha256(token);
    const { rows } = await query(
      `SELECT u.id, u.username, u.name, u.role, u.employee_id
       FROM app_sessions s JOIN app_users u ON u.id = s.user_id
       WHERE s.token_hash=$1`,
      [hash]
    );
    if (rows[0]) user = toPublicUser(rows[0]);
    await query('DELETE FROM app_sessions WHERE token_hash=$1', [hash]);
  }
  setSessionCookie(req, res, '', 0);
  if (user) {
    await writeAudit(null, user, 'auth.logout', 'user', user.id, { username: user.username });
  }
}

const LAST_SEEN_TOUCH_MS = 60 * 1000;

async function resolveSessionUser(req, res) {
  await ensureUserAuthSchema();
  const token = readSessionCookie(req);
  if (!token) return null;
  const now = new Date();
  const hash = sha256(token);
  // One round trip: session + user + role (was 3 sequential queries on every API request).
  const { rows } = await query(
    `SELECT s.expires_at, s.last_seen_at, u.id, u.username, u.name, u.role, u.employee_id, u.is_active,
            r.slug AS r_slug, r.name_ar AS r_name_ar, r.name_en AS r_name_en, r.is_system AS r_is_system,
            r.superuser AS r_superuser, r.home_path AS r_home_path, r.grants_json AS r_grants_json,
            r.field_rules_json AS r_field_rules_json, r.is_customized AS r_is_customized
     FROM app_sessions s
     JOIN app_users u ON u.id = s.user_id
     LEFT JOIN app_roles r ON r.slug = u.role
     WHERE s.token_hash=$1 AND s.expires_at > $2 AND u.is_active=$3`,
    [hash, now.toISOString(), true]
  );
  const row = rows[0];
  if (!row) return null;

  const expiresMs = new Date(row.expires_at).getTime();
  if (expiresMs - now.getTime() < SLIDING_REFRESH_MS) {
    const nextExpires = new Date(now.getTime() + SESSION_MS).toISOString();
    await query('UPDATE app_sessions SET expires_at=$2, last_seen_at=$3 WHERE token_hash=$1', [hash, nextExpires, now.toISOString()]);
    setSessionCookie(req, res, token, SESSION_DAYS * 24 * 3600);
  } else if (!row.last_seen_at || now.getTime() - new Date(row.last_seen_at).getTime() > LAST_SEEN_TOUCH_MS) {
    // last_seen is informational: write it at most once a minute instead of on every request.
    await query('UPDATE app_sessions SET last_seen_at=$2 WHERE token_hash=$1', [hash, now.toISOString()]);
  }
  // Joined role row when the slug matches exactly; otherwise (aliases) do the normalising lookup.
  const roleMeta = row.r_slug
    ? buildRoleMeta(row.r_slug, {
        slug: row.r_slug, name_ar: row.r_name_ar, name_en: row.r_name_en, is_system: row.r_is_system,
        superuser: row.r_superuser, home_path: row.r_home_path, grants_json: row.r_grants_json,
        field_rules_json: row.r_field_rules_json, is_customized: row.r_is_customized,
      })
    : await resolveRoleMeta(row.role);
  return toPublicUser(row, roleMeta);
}

async function changeOwnPassword(req, res) {
  await ensureUserAuthSchema();
  const currentPassword = String(req.body?.currentPassword ?? '');
  const newPassword = String(req.body?.newPassword ?? '');
  const problem = passwordProblem(newPassword);
  if (problem) throw new HttpError(422, 'VALIDATION', problem, { newPassword: problem });

  const { rows } = await query('SELECT * FROM app_users WHERE id=$1', [req.user.id]);
  const user = rows[0];
  if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
    throw new HttpError(401, 'BAD_PASSWORD', 'كلمة المرور الحالية غير صحيحة');
  }

  const nextHash = await hashPassword(newPassword);
  await query('UPDATE app_users SET password_hash=$2, updated_at=NOW() WHERE id=$1', [user.id, nextHash]);
  await endUserSessions(user.id);
  await startUserSession(req, res, user.id);
  await writeAudit(null, req.user, 'auth.password_change', 'user', user.id, {});
}

async function syncEmployeeUser(emp, { username, password, name, role, status }) {
  await ensureUserAuthSchema();
  const cleanUsername = String(username || '').trim().toLowerCase();
  const userId = `usr-${emp.id}`;
  const isActive = status !== 'inactive';
  const mappedRole = effectiveRole(role);

  const { rows } = await query('SELECT * FROM app_users WHERE employee_id=$1 OR id=$2', [emp.id, userId]);
  const existing = rows[0];

  if (!cleanUsername) {
    if (existing) {
      await query('UPDATE app_users SET is_active=false, updated_at=NOW() WHERE id=$1', [existing.id]);
      await endUserSessions(existing.id);
    }
    return;
  }

  if (existing) {
    const roleChanged = effectiveRole(existing.role) !== mappedRole;
    const deactivated = !isActive;
    const passwordChanged = typeof password === 'string' && password.length > 0;
    const nextHash = passwordChanged ? await hashPassword(password) : existing.password_hash;
    await query(
      `UPDATE app_users
       SET username=$2, name=$3, role=$4, password_hash=$5, is_active=$6, updated_at=NOW()
       WHERE id=$1`,
      [existing.id, cleanUsername, name || cleanUsername, mappedRole, nextHash, isActive]
    );
    if (roleChanged || deactivated || passwordChanged) {
      await endUserSessions(existing.id);
    }
    return;
  }

  const passToUse = typeof password === 'string' && password.length > 0
    ? password
    : initialPasswordFallback();
  const hash = await hashPassword(passToUse);
  await query(
    `INSERT INTO app_users (id, username, name, role, password_hash, employee_id, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (username) DO UPDATE
     SET name=$3, role=$4, password_hash=$5, employee_id=$6, is_active=$7, updated_at=NOW()`,
    [userId, cleanUsername, name || cleanUsername, mappedRole, hash, emp.id, isActive]
  );
}

async function deactivateEmployeeUser(employeeId) {
  await ensureUserAuthSchema();
  const { rows } = await query('SELECT id FROM app_users WHERE employee_id=$1', [employeeId]);
  for (const r of rows) {
    await query('UPDATE app_users SET is_active=false, updated_at=NOW() WHERE id=$1', [r.id]);
    await endUserSessions(r.id);
  }
}

async function updateOwnerAccount({ username, password, name }) {
  await ensureUserAuthSchema();
  const { rows } = await query("SELECT * FROM app_users WHERE id='usr-owner'");
  const owner = rows[0];
  const cleanUsername = username ? String(username).trim().toLowerCase() : owner?.username || 'elmashad';
  if (owner) {
    const nextHash = password ? await hashPassword(password) : owner.password_hash;
    await query(
      'UPDATE app_users SET username=$2, name=$3, password_hash=$4, updated_at=NOW() WHERE id=$1',
      [owner.id, cleanUsername, name || owner.name, nextHash]
    );
    if (password || (username && cleanUsername !== owner.username)) {
      await endUserSessions(owner.id);
    }
  } else if (password) {
    await query(
      `INSERT INTO app_users (id, username, name, role, password_hash, is_active)
       VALUES ('usr-owner', $1, $2, 'admin', $3, true)`,
      [cleanUsername, name || 'المدير', await hashPassword(password)]
    );
  }
}

module.exports = {
  SESSION_COOKIE,
  currentSessionHash,
  effectiveRole,
  resolveRoleMeta,
  buildRoleMeta,
  ensureUserAuthSchema,
  resetUserAuthCache,
  loginUser,
  logoutUser,
  resolveSessionUser,
  changeOwnPassword,
  endUserSessions,
  writeAudit,
  syncEmployeeUser,
  deactivateEmployeeUser,
  updateOwnerAccount,
};
