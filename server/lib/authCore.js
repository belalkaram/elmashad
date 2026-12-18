const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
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
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const expected = Buffer.from(parts[2], 'base64');
  const actual = await scrypt(password, Buffer.from(parts[1], 'base64'), expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

const passwordProblem = p =>
  typeof p !== 'string' || p.length < 8 ? 'كلمة المرور 8 أحرف على الأقل'
    : p.length > 200 ? 'كلمة المرور طويلة جدًا'
      : null;

const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('hex');

function readCookie(req, cookieName) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name === cookieName) return value;
  }
  return null;
}

function setCookie(req, res, cookieName, value, maxAgeSeconds, path = '/api') {
  const https = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const cookie = `${cookieName}=${value}; Path=${path}; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${https ? '; Secure' : ''}`;
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookie);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.filter(c => !c.startsWith(`${cookieName}=`)), cookie]);
  } else if (typeof existing === 'string' && !existing.startsWith(`${cookieName}=`)) {
    res.setHeader('Set-Cookie', [existing, cookie]);
  } else {
    res.setHeader('Set-Cookie', cookie);
  }
}

const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

module.exports = {
  HttpError,
  hashPassword,
  verifyPassword,
  passwordProblem,
  sha256,
  readCookie,
  setCookie,
  DUMMY_HASH,
  MAX_ATTEMPTS,
  LOCK_MINUTES,
};
