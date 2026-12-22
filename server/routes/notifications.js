const router = require('express').Router();
const notifications = require('../lib/notify');

const handle = fn => async (req, res, next) => {
  try { res.json(await fn(req)); } catch (err) { next(err); }
};

// Everything here belongs to the signed-in user: what they may see, what they read, what they chose.
router.get('/', handle(req => notifications.listFor(req.user)));

router.get('/prefs', handle(req => notifications.getPrefs(req.user.id)));
router.put('/prefs', handle(req => notifications.savePrefs(req.user.id, req.body)));

// Notifications are created by the server only. Older app versions may still have some in their offline queue:
// accept them so the queue empties, without storing anything.
router.post('/', handle(async req => req.body));

router.put('/read-all', handle(async req => {
  await notifications.markAllRead(req.user.id);
  return { ok: true };
}));

router.put('/:id', handle(async req => {
  await notifications.markRead(req.user.id, req.params.id);
  return { ok: true, id: req.params.id };
}));

router.delete('/', handle(async req => {
  await notifications.clearFor(req.user.id);
  return { ok: true };
}));

module.exports = router;
