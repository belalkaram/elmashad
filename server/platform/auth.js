// Super admin sign-in: scrypt password hashes, server-side sessions and an HttpOnly cookie.
// Completely separate from the cafe's own users.
const crypto = require('crypto');
const { promisify } = require('util');
const { query } = require('../db');
const { ensureSchema } = require('./store');

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'elmashad_super';
const SESSION_HOURS = 12;
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    Object.assign(this, { status, code, fields });
  }
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const passwordProblem = p =>
  typeof p !== 'string' || p.length < 8 ? 'كلمة المرور 8 أحرف على الأقل'
    : p.length > 200 ? 'كلمة المرور طويلة جدًا'
      : null;

const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');

const readCookie = req => {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
  return null;
};

const setCookie = (req, res, value, maxAgeSeconds) => {
  const https = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie',
    `${COOKIE}=${value}; Path=/api/platform; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${https ? '; Secure' : ''}`);
};

const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

async function login(req, res) {
  await ensureSchema();
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const { rows } = await query('SELECT * FROM platform_admins WHERE email=$1', [email]);
  const admin = rows[0];

  if (admin?.locked_until && new Date(admin.locked_until) > new Date()) {
    throw new HttpError(429, 'LOCKED', `محاولات كتير غلط. جرّب تاني بعد ${LOCK_MINUTES} دقيقة.`);
  }
  // Always verify something, so the response time does not reveal whether the email exists.
  const ok = await verifyPassword(password, admin?.password_hash ?? await DUMMY_HASH);
  if (!admin || !ok || !admin.is_active) {
    if (admin && !ok) {
      const { rows: [{ failed_attempts: failed }] } = await query(
        'UPDATE platform_admins SET failed_attempts=failed_attempts+1 WHERE id=$1 RETURNING failed_attempts', [admin.id]);
      if (failed >= MAX_ATTEMPTS) {
        await query('UPDATE platform_admins SET failed_attempts=0, locked_until=$2 WHERE id=$1',
          [admin.id, new Date(Date.now() + LOCK_MINUTES * 60000).toISOString()]);
      }
    }
    throw new HttpError(401, 'BAD_LOGIN', 'البريد أو كلمة المرور غير صحيحة');
  }

  const now = new Date().toISOString();
  await query('UPDATE platform_admins SET failed_attempts=0, locked_until=NULL, last_login_at=$2 WHERE id=$1', [admin.id, now]);
  await query('DELETE FROM platform_sessions WHERE expires_at < $1', [now]);
  await startSession(req, res, admin.id);
  return admin;
}

async function startSession(req, res, adminId) {
  const token = crypto.randomBytes(32).toString('hex');
  await query('INSERT INTO platform_sessions (token_hash, admin_id, expires_at) VALUES ($1,$2,$3)',
    [sha256(token), adminId, new Date(Date.now() + SESSION_HOURS * 3600000).toISOString()]);
  setCookie(req, res, token, SESSION_HOURS * 3600);
}

async function logout(req, res) {
  const token = readCookie(req);
  if (token) await query('DELETE FROM platform_sessions WHERE token_hash=$1', [sha256(token)]);
  setCookie(req, res, '', 0);
}

const endSessions = adminId => query('DELETE FROM platform_sessions WHERE admin_id=$1', [adminId]);

/** Express middleware: only a signed-in, active super admin gets through. */
async function requireSuperAdmin(req, _res, next) {
  try {
    await ensureSchema();
    const token = readCookie(req);
    const { rows } = token ? await query(
      `SELECT a.id, a.email, a.name, a.password_hash FROM platform_sessions s
       JOIN platform_admins a ON a.id = s.admin_id
       WHERE s.token_hash=$1 AND s.expires_at > $2 AND a.is_active=$3`,
      [sha256(token), new Date().toISOString(), true]) : { rows: [] };
    if (!rows[0]) throw new HttpError(401, 'SIGN_IN', 'سجّل الدخول الأول');
    req.superAdmin = rows[0];
    next();
  } catch (e) { next(e); }
}

async function createAdmin({ email, name, password }) {
  await ensureSchema();
  const fields = {};
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const cleanName = String(name ?? '').trim().slice(0, 80);
  if (!/^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/.test(cleanEmail)) fields.email = 'بريد إلكتروني غير صالح';
  if (cleanName.length < 2) fields.name = 'الاسم مطلوب';
  const problem = passwordProblem(password);
  if (problem) fields.password = problem;
  if (!fields.email && (await query('SELECT id FROM platform_admins WHERE email=$1', [cleanEmail])).rows.length) {
    fields.email = 'البريد مستخدم لمشرف تاني';
  }
  if (Object.keys(fields).length) throw new HttpError(422, 'INVALID', 'راجع البيانات المكتوبة', fields);
  const id = crypto.randomUUID();
  await query('INSERT INTO platform_admins (id, email, name, password_hash) VALUES ($1,$2,$3,$4)',
    [id, cleanEmail, cleanName, await hashPassword(password)]);
  return { id, email: cleanEmail, name: cleanName };
}

module.exports = {
  HttpError, hashPassword, verifyPassword, passwordProblem, login, logout, startSession, endSessions, requireSuperAdmin, createAdmin,
};
