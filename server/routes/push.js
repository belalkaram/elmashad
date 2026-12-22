const router = require('express').Router();
const { query } = require('../db');
const { HttpError } = require('../lib/authCore');
const { currentSessionHash } = require('../lib/userAuth');
const push = require('../lib/push');

const handle = fn => async (req, res, next) => {
  try { res.json(await fn(req)); } catch (err) { next(err); }
};

const toDevice = r => ({
  id: r.id,
  deviceName: r.device_name || '',
  createdAt: r.created_at,
  lastSeenAt: r.last_seen_at,
  lastReceivedAt: r.last_received_at || null,
  lastConfirmedAt: r.last_confirmed_at || null,
  lastError: r.last_error || null,
});

const toDelivery = r => ({
  id: r.id, sentAt: r.sent_at, receivedAt: r.received_at || null, seenAt: r.seen_at || null, error: r.error || null,
});

async function ownDelivery(req) {
  await push.ensurePushSchema();
  const { rows } = await query(
    `SELECT d.* FROM push_deliveries d JOIN push_subscriptions p ON p.id = d.subscription_id
     WHERE d.id=$1 AND p.user_id=$2`,
    [req.params.id, req.user.id]
  );
  if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'الاختبار ده مش موجود أو الاشتراك انتهى');
  return rows[0];
}

// Is the server ready, is this device registered, and what else is registered for this user?
router.post('/status', handle(async req => {
  await push.ensurePushSchema();
  await push.purgeDeadSubscriptions();
  const { rows } = await query('SELECT * FROM push_subscriptions WHERE user_id=$1 ORDER BY last_seen_at DESC', [req.user.id]);
  const vapid = push.vapidConfig();
  const mine = req.body?.endpoint ? rows.find(r => r.endpoint === req.body.endpoint) : null;
  return {
    configured: Boolean(vapid),
    publicKey: vapid?.publicKey ?? null,
    device: mine ? toDevice(mine) : null,
    devices: rows.map(toDevice),
  };
}));

router.post('/subscribe', handle(async req => {
  const { endpoint, keys, deviceName } = req.body || {};
  const saved = await push.saveSubscription({
    userId: req.user.id, sessionHash: currentSessionHash(req), endpoint, keys, deviceName,
  });
  if (!saved) throw new HttpError(409, 'NOT_SAVED', 'الاشتراك ماتحفظش، جرّب تاني');
  return toDevice(saved);
}));

router.delete('/devices/:id', handle(async req => {
  await push.ensurePushSchema();
  await query('DELETE FROM push_subscriptions WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  return { ok: true };
}));

// A new test cancels the previous confirmation: "confirmed" always means the latest test passed.
router.post('/test', handle(async req => {
  const sub = await push.findSubscription(req.user.id, { id: req.body?.deviceId });
  if (!sub) throw new HttpError(404, 'NOT_FOUND', 'الجهاز ده مش مسجّل للإشعارات');
  await push.purgeOldDeliveries();
  await query('UPDATE push_subscriptions SET last_confirmed_at=NULL WHERE id=$1', [sub.id]);
  return push.sendToSubscription(sub, {
    kind: 'test',
    title: 'Terrèa: إشعار تجريبي',
    body: 'الإشعارات وصلت للجهاز ده. اضغط هنا للتأكيد.',
    url: '/#/settings/notifications',
    tag: 'terrea-test',
  });
}));

router.get('/deliveries/:id', handle(async req => toDelivery(await ownDelivery(req))));

// The user's own answer to "did you see it?": the phone can receive a notification and keep it silent.
router.post('/deliveries/:id/confirm', handle(async req => {
  const delivery = await ownDelivery(req);
  if (req.body?.seen !== true) {
    await query("UPDATE push_subscriptions SET last_confirmed_at=NULL, last_error='NOT_SEEN' WHERE id=$1", [delivery.subscription_id]);
    return { ok: true };
  }
  if (!delivery.received_at) throw new HttpError(409, 'NOT_RECEIVED', 'الجهاز لسه ما أكدش استلام الإشعار');
  await push.markSeen(delivery);
  return { ok: true };
}));

// Receipt from the service worker (public route: authorised by the one-off token inside the message).
router.post('/ack', handle(async req => {
  await push.acknowledge(req.body || {});
  return { ok: true };
}));

// Who on the team has a confirmed device (needs permission to view users, see rbac.js).
router.get('/team', handle(async () => {
  await push.ensurePushSchema();
  await push.purgeDeadSubscriptions();
  const [users, subs] = await Promise.all([
    query('SELECT id, name, username FROM app_users WHERE is_active=$1 ORDER BY name', [true]),
    query('SELECT user_id, last_confirmed_at FROM push_subscriptions'),
  ]);
  return users.rows.map(u => {
    const own = subs.rows.filter(s => s.user_id === u.id);
    return { id: u.id, name: u.name || u.username, devices: own.length, confirmed: own.filter(s => s.last_confirmed_at).length };
  });
}));

module.exports = router;
