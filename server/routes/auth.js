const router = require('express').Router();
const auditRouter = require('express').Router();
const { query } = require('../db');
const {
  loginUser,
  logoutUser,
  changeOwnPassword,
  ensureUserAuthSchema,
} = require('../lib/userAuth');

router.post('/login', async (req, res, next) => {
  try {
    const user = await loginUser(req, res);
    res.json({ ok: true, user });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    await logoutUser(req, res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', async (req, res) => {
  res.json({ ok: true, user: req.user });
});

router.put('/password', async (req, res, next) => {
  try {
    await changeOwnPassword(req, res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/password', async (req, res, next) => {
  try {
    await changeOwnPassword(req, res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

auditRouter.get('/', async (req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const limit = Math.min(Math.max(parseInt(req.query.limit || '200', 10) || 200, 1), 500);
    const { action, userId } = req.query;
    const clauses = [];
    const params = [];
    if (action) {
      params.push(String(action));
      clauses.push(`action = $${params.length}`);
    }
    if (userId) {
      params.push(String(userId));
      clauses.push(`user_id = $${params.length}`);
    }
    params.push(limit);
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await query(
      `SELECT id, user_id, username, role, action, entity_type, entity_id, details, created_at
       FROM audit_log ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params
    );
    res.json(rows.map(r => ({
      id: r.id,
      userId: r.user_id,
      username: r.username,
      role: r.role,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      details: typeof r.details === 'string' ? JSON.parse(r.details || '{}') : (r.details || {}),
      createdAt: r.created_at,
    })));
  } catch (err) {
    next(err);
  }
});

module.exports = { router, auditRouter };
