// Web Push: device subscriptions, encrypted sending and delivery receipts.
// A subscription is only used while the session that registered it is alive, so signing out, an expired
// session or a disabled account stops the notifications of that device without any extra bookkeeping.
const crypto = require('crypto');
const webpush = require('web-push');
const { query } = require('../db');
const { HttpError } = require('./authCore');

const SEND_TIMEOUT_MS = 8000;
const KEEP_DELIVERIES_MS = 30 * 24 * 3600 * 1000;
const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('hex');

let schemaPromise = null;
function ensurePushSchema() {
  schemaPromise ??= (async () => {
    await query(`CREATE TABLE IF NOT EXISTS push_subscriptions (
      id VARCHAR(60) PRIMARY KEY,
      user_id VARCHAR(100) NOT NULL,
      session_hash VARCHAR(64) NOT NULL,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      device_name VARCHAR(120),
      created_at TIMESTAMPTZ,
      last_seen_at TIMESTAMPTZ,
      last_received_at TIMESTAMPTZ,
      last_confirmed_at TIMESTAMPTZ,
      last_error TEXT
    )`);
    await query(`CREATE TABLE IF NOT EXISTS push_deliveries (
      id VARCHAR(60) PRIMARY KEY,
      subscription_id VARCHAR(60) NOT NULL,
      token_hash VARCHAR(64) NOT NULL,
      kind VARCHAR(40),
      sent_at TIMESTAMPTZ,
      received_at TIMESTAMPTZ,
      seen_at TIMESTAMPTZ,
      error TEXT
    )`);
  })().catch(err => { schemaPromise = null; throw err; });
  return schemaPromise;
}

function vapidConfig() {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || '').trim();
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

// The server posts to the endpoint a browser hands us, so only real push services are accepted.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /^jmt17\.google\.com$/, /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/,
];
function isPushEndpoint(value) {
  let url;
  try { url = new URL(String(value)); } catch { return false; }
  if (process.env.NODE_ENV === 'test' && url.hostname === '127.0.0.1') return true;
  return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some(re => re.test(url.hostname));
}

const isKey = (value, bytes) =>
  typeof value === 'string' && /^[\w-]+=*$/.test(value) && Buffer.from(value, 'base64url').length === bytes;

async function purgeDeadSubscriptions() {
  await query(
    'DELETE FROM push_subscriptions WHERE session_hash NOT IN (SELECT token_hash FROM app_sessions WHERE expires_at > $1)',
    [new Date().toISOString()]
  );
}

async function saveSubscription({ userId, sessionHash, endpoint, keys, deviceName }) {
  if (!isPushEndpoint(endpoint) || !isKey(keys?.p256dh, 65) || !isKey(keys?.auth, 16)) {
    throw new HttpError(422, 'VALIDATION', 'بيانات اشتراك الإشعارات غير صالحة');
  }
  await ensurePushSchema();
  await purgeDeadSubscriptions();
  const now = new Date().toISOString();
  // Another account signed in on the same device: the old confirmation does not count for it.
  await query('DELETE FROM push_subscriptions WHERE endpoint=$1 AND user_id<>$2', [endpoint, userId]);
  await query(
    `INSERT INTO push_subscriptions (id, user_id, session_hash, endpoint, p256dh, auth, device_name, created_at, last_seen_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)
     ON CONFLICT (endpoint) DO UPDATE SET session_hash=$3, p256dh=$5, auth=$6, device_name=$7, last_seen_at=$8`,
    [`ps_${crypto.randomUUID()}`, userId, sessionHash, endpoint, keys.p256dh, keys.auth, String(deviceName || 'جهاز').slice(0, 120), now]
  );
  return findSubscription(userId, { endpoint });
}

async function findSubscription(userId, { endpoint, id }) {
  await ensurePushSchema();
  const { rows } = await query(
    `SELECT p.* FROM push_subscriptions p
     JOIN app_sessions s ON s.token_hash = p.session_hash
     JOIN app_users u ON u.id = p.user_id
     WHERE p.user_id=$1 AND ${endpoint ? 'p.endpoint' : 'p.id'}=$2 AND s.expires_at > $3 AND u.is_active=$4`,
    [userId, String(endpoint || id || ''), new Date().toISOString(), true]
  );
  return rows[0] || null;
}

/** Sends one message to one device. Never throws: the outcome is recorded and returned. */
async function sendToSubscription(sub, { title, body, url = '/', tag, kind = 'general' }) {
  await ensurePushSchema();
  const id = `pd_${crypto.randomUUID()}`;
  const token = crypto.randomBytes(24).toString('base64url');
  const vapidDetails = vapidConfig();
  let error = null;
  let gone = false;

  // Stored before sending: the receipt can come back before the push service answers.
  await query(
    'INSERT INTO push_deliveries (id, subscription_id, token_hash, kind, sent_at) VALUES ($1,$2,$3,$4,$5)',
    [id, sub.id, sha256(token), kind, new Date().toISOString()]
  );
  if (!vapidDetails) {
    error = 'NOT_CONFIGURED';
  } else {
    try {
      const request = webpush.generateRequestDetails(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ id, token, title, body, url, tag: tag || id }),
        { vapidDetails, TTL: 3600, urgency: 'high' }
      );
      const headers = { ...request.headers };
      delete headers['Content-Length']; // fetch sets it
      const res = await fetch(request.endpoint, {
        method: 'POST', headers, body: request.body, redirect: 'manual', signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!res.ok) {
        gone = res.status === 404 || res.status === 410;
        const detail = (await res.text().catch(() => '')).slice(0, 200);
        error = gone ? 'EXPIRED' : `PUSH_${res.status}${detail ? `: ${detail}` : ''}`;
      }
    } catch (err) {
      error = err.name === 'TimeoutError' ? 'TIMEOUT' : `SEND_FAILED: ${String(err.message).slice(0, 200)}`;
    }
  }

  if (error) await query('UPDATE push_deliveries SET error=$2 WHERE id=$1', [id, error]);
  if (gone) await query('DELETE FROM push_subscriptions WHERE id=$1', [sub.id]);
  else await query('UPDATE push_subscriptions SET last_error=$2 WHERE id=$1', [sub.id, error]);
  return { id, ok: !error, error };
}

/** Receipt from the device's service worker. The one-off token travelled inside the encrypted message. */
async function acknowledge({ id, token, event }) {
  await ensurePushSchema();
  const { rows } = await query('SELECT * FROM push_deliveries WHERE id=$1', [String(id || '')]);
  const row = rows[0];
  if (!row || row.token_hash !== sha256(token || '')) throw new HttpError(404, 'NOT_FOUND', 'الإشعار غير موجود');
  const now = new Date().toISOString();
  if (event === 'failed') {
    await query("UPDATE push_deliveries SET error='NOT_SHOWN' WHERE id=$1", [row.id]);
    await query("UPDATE push_subscriptions SET last_error='NOT_SHOWN' WHERE id=$1", [row.subscription_id]);
    return;
  }
  if (!row.received_at) {
    await query('UPDATE push_deliveries SET received_at=$2 WHERE id=$1', [row.id, now]);
    await query('UPDATE push_subscriptions SET last_received_at=$2 WHERE id=$1', [row.subscription_id, now]);
  }
  if (event === 'seen') await markSeen(row, now);
}

async function markSeen(delivery, now = new Date().toISOString()) {
  await query('UPDATE push_deliveries SET seen_at=$2 WHERE id=$1', [delivery.id, now]);
  await query('UPDATE push_subscriptions SET last_confirmed_at=$2 WHERE id=$1', [delivery.subscription_id, now]);
}

async function purgeOldDeliveries() {
  await query('DELETE FROM push_deliveries WHERE sent_at < $1', [new Date(Date.now() - KEEP_DELIVERIES_MS).toISOString()]);
}

module.exports = {
  ensurePushSchema, vapidConfig, isPushEndpoint, saveSubscription, findSubscription, purgeDeadSubscriptions,
  sendToSubscription, acknowledge, markSeen, purgeOldDeliveries,
};
