// In-app notifications: records what happened, decides who may see it, and pushes it to their devices.
// Called after an operation is committed. Nothing here may fail or noticeably delay the operation itself.
const { waitUntil } = require('@vercel/functions');
const { query } = require('../db');
const { ensureColumns } = require('../columns');
const { buildRoleMeta, currentSessionHash, ensureUserAuthSchema, effectiveRole } = require('./userAuth');
const push = require('./push');
const {
  NOTIFICATION_TYPE_BY_ID, typesForPermissions, modeOf, sanitizePrefs, isQuietNow,
} = require('../../core/notifications.mjs');

const KEEP_MS = 45 * 24 * 3600 * 1000;
const LIST_LIMIT = 100;

let schemaPromise = null;
function ensureNotificationSchema() {
  schemaPromise ??= (async () => {
    await ensureColumns('notifications', { kind: 'VARCHAR(40)', url: 'VARCHAR(200)', actor_id: 'VARCHAR(100)' });
    await query('CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at)');
    // read_until / cleared_until cover "mark all as read" and "clear" without a row per notification.
    await query(`CREATE TABLE IF NOT EXISTS notification_state (
      user_id VARCHAR(100) PRIMARY KEY,
      prefs TEXT,
      read_until TIMESTAMPTZ,
      cleared_until TIMESTAMPTZ
    )`);
    await query(`CREATE TABLE IF NOT EXISTS notification_reads (
      user_id VARCHAR(100) NOT NULL,
      notification_id VARCHAR(100) NOT NULL,
      PRIMARY KEY (user_id, notification_id)
    )`);
    await purgeOld();
  })().catch(err => { schemaPromise = null; throw err; });
  return schemaPromise;
}

async function purgeOld() {
  await query('DELETE FROM notifications WHERE kind IS NOT NULL AND created_at < $1', [new Date(Date.now() - KEEP_MS).toISOString()]);
  await query('DELETE FROM notification_reads WHERE notification_id NOT IN (SELECT id FROM notifications)');
}

const parsePrefs = raw => {
  try { return sanitizePrefs(JSON.parse(raw || '{}')); } catch { return sanitizePrefs({}); }
};
const time = v => (v ? new Date(v).getTime() : 0);

async function stateOf(userId) {
  await ensureNotificationSchema();
  const { rows } = await query('SELECT * FROM notification_state WHERE user_id=$1', [userId]);
  return { prefs: parsePrefs(rows[0]?.prefs), readUntil: time(rows[0]?.read_until), clearedUntil: time(rows[0]?.cleared_until) };
}

async function saveState(userId, column, value) {
  await ensureNotificationSchema();
  await query(
    `INSERT INTO notification_state (user_id, ${column}) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET ${column}=$2`,
    [userId, value]
  );
}

const visibleTypes = (permissions, prefs) => typesForPermissions(permissions).filter(t => modeOf(prefs, t) !== 'off');

async function listFor(user) {
  const { prefs, readUntil, clearedUntil } = await stateOf(user.id);
  const kinds = visibleTypes(user.permissions, prefs).map(t => t.id);
  if (kinds.length === 0) return [];
  const { rows } = await query(
    `SELECT n.*, r.notification_id AS read_mark
     FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = $1
     WHERE n.created_at > $2 AND n.kind IN (${kinds.map((_, i) => `$${i + 3}`).join(',')})
     ORDER BY n.created_at DESC LIMIT ${LIST_LIMIT}`,
    [user.id, new Date(clearedUntil).toISOString(), ...kinds]
  );
  return rows.map(r => ({
    id: r.id, kind: r.kind, url: r.url || '/',
    titleAr: r.title_ar, titleEn: r.title_en, messageAr: r.message_ar, messageEn: r.message_en,
    type: r.type, createdAt: r.created_at,
    isRead: Boolean(r.read_mark) || time(r.created_at) <= readUntil,
    isOwn: r.actor_id === user.id,
  }));
}

async function markRead(userId, id) {
  await ensureNotificationSchema();
  await query('INSERT INTO notification_reads (user_id, notification_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId, id]);
}
const markAllRead = userId => saveState(userId, 'read_until', new Date().toISOString());
const clearFor = userId => saveState(userId, 'cleared_until', new Date().toISOString());

const getPrefs = async userId => (await stateOf(userId)).prefs;
async function savePrefs(userId, input) {
  const prefs = sanitizePrefs(input);
  await saveState(userId, 'prefs', JSON.stringify(prefs));
  return prefs;
}

/** Sends the new notifications to every signed-in device whose user may see them and asked for push. */
async function pushToDevices(events, actorSession) {
  if (!push.vapidConfig()) return;
  await push.ensurePushSchema();
  const { rows: devices } = await query(
    `SELECT p.*, u.role AS user_role, st.prefs AS user_prefs
     FROM push_subscriptions p
     JOIN app_sessions s ON s.token_hash = p.session_hash
     JOIN app_users u ON u.id = p.user_id
     LEFT JOIN notification_state st ON st.user_id = p.user_id
     WHERE s.expires_at > $1 AND u.is_active = $2`,
    [new Date().toISOString(), true]
  );
  if (devices.length === 0) return;
  const { rows: roles } = await query('SELECT * FROM app_roles');

  await Promise.all(devices.map(async device => {
    const prefs = parsePrefs(device.user_prefs);
    if (isQuietNow(prefs) || (!prefs.ownDevice && device.session_hash === actorSession)) return;
    const slug = effectiveRole(device.user_role);
    const { permissions } = buildRoleMeta(slug, roles.find(r => r.slug === slug));
    const wanted = new Set(typesForPermissions(permissions).filter(t => modeOf(prefs, t) === 'push').map(t => t.id));
    for (const e of events) {
      if (!wanted.has(e.kind)) continue;
      await push.sendToSubscription(device, { kind: e.kind, title: e.titleAr, body: e.messageAr, url: `/#${e.url}`, tag: e.id });
    }
  }));
}

/**
 * Records events and pushes them. `events`: { kind, ref, titleAr, titleEn, messageAr, messageEn, type }.
 * kind + ref identify an event, so a repeated request never notifies twice. Never throws.
 */
async function notify(req, events) {
  const list = (events || []).filter(Boolean);
  if (list.length === 0) return;
  try {
    await ensureUserAuthSchema();
    await ensureNotificationSchema();
    const created = [];
    for (const e of list) {
      const row = {
        type: 'info', ...e, titleAr: isolateNumbers(e.titleAr), messageAr: isolateNumbers(e.messageAr),
        id: `ntf-${e.kind}-${e.ref}`.slice(0, 100), url: NOTIFICATION_TYPE_BY_ID.get(e.kind).url,
      };
      const { rowCount } = await query(
        `INSERT INTO notifications (id, kind, url, actor_id, title_ar, title_en, message_ar, message_en, type, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [row.id, row.kind, row.url, req.user?.id || null, row.titleAr, row.titleEn, row.messageAr, row.messageEn, row.type, new Date().toISOString()]
      );
      if (rowCount > 0) created.push(row);
    }
    if (created.length === 0) return;
    // On Vercel waitUntil keeps the function alive after the response; a normal server simply keeps running.
    waitUntil(pushToDevices(created, req.user ? currentSessionHash(req) : null)
      .catch(err => console.error('Push failed:', err.message)));
  } catch (err) {
    console.error('Notification failed:', err.message);
  }
}

// Keeps invoice numbers (01-000501) and signed amounts (-3) in reading order inside Arabic text.
const isolateNumbers = text => String(text).replace(/\w+(?:-\w+)+|(?<!\S)[+-]\d+(?:\.\d+)?/g, m => `\u2066${m}\u2069`);

const money = n => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`;
const moneyEn = n => `EGP ${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const PAYMENT = { cash: ['كاش', 'cash'], instapay: ['InstaPay', 'InstaPay'], card: ['InstaPay', 'InstaPay'], credit: ['آجل', 'credit'] };
const payment = method => PAYMENT[String(method || '').toLowerCase()] || [String(method || ''), String(method || '')];

/** One event for all items that crossed their minimum in this operation (see stockAlerts in lib/stock.js). */
function stockLowEvent(ref, alerts) {
  if (!alerts?.length) return null;
  const anyOut = alerts.some(a => a.qty <= 0);
  const line = (a, ar) => (a.qty <= 0
    ? `${ar ? a.nameAr : a.nameEn}: ${ar ? 'خلص' : 'out of stock'}`
    : `${ar ? a.nameAr : a.nameEn}: ${ar ? 'باقي' : 'left'} ${a.qty} ${a.unit}`);
  const text = ar => alerts.slice(0, 5).map(a => line(a, ar)).join(ar ? '، ' : ', ')
    + (alerts.length > 5 ? (ar ? ` و${alerts.length - 5} كمان` : ` and ${alerts.length - 5} more`) : '');
  return {
    kind: 'stock_low', ref, type: anyOut ? 'error' : 'warning',
    titleAr: anyOut ? 'صنف خلص من المخزن' : 'صنف وصل لحد النقص', titleEn: anyOut ? 'Out of stock' : 'Low stock',
    messageAr: text(true), messageEn: text(false),
  };
}

module.exports = {
  notify, listFor, markRead, markAllRead, clearFor, getPrefs, savePrefs,
  money, moneyEn, payment, stockLowEvent,
};
