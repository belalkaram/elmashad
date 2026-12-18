const router = require('express').Router();
const { query } = require('../db');

let tableEnsured = false;
async function ensureDevicesTable() {
  if (tableEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS pos_devices (
      device_key VARCHAR(100) PRIMARY KEY,
      code VARCHAR(16) UNIQUE NOT NULL,
      label VARCHAR(100),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  tableEnsured = true;
}

router.use((_req, _res, next) => {
  ensureDevicesTable().then(() => next(), next);
});

async function getLastSequenceForCode(code) {
  const prefix = `${code}-`;
  const { rows } = await query(
    `SELECT order_number FROM orders WHERE order_number LIKE $1`,
    [`${prefix}%`]
  );
  let maxSeq = 0;
  for (const r of rows) {
    const raw = String(r.order_number || '');
    if (!raw.startsWith(prefix)) continue;
    const tail = raw.slice(prefix.length);
    const num = parseInt(tail, 10);
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }
  return maxSeq;
}

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT device_key, code, label, created_at, last_seen_at FROM pos_devices ORDER BY code ASC`
    );
    res.json(
      rows.map(r => ({
        deviceKey: r.device_key,
        code: r.code,
        label: r.label,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
      }))
    );
  } catch (e) {
    next(e);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const deviceKey = String(req.body?.deviceKey || '').trim();
    const label = String(req.body?.label || 'POS').trim().slice(0, 100);
    if (!deviceKey) {
      return res.status(400).json({ ok: false, error: 'deviceKey is required' });
    }

    const existing = await query(
      `SELECT device_key, code, label FROM pos_devices WHERE device_key = $1`,
      [deviceKey]
    );
    if (existing.rows.length > 0) {
      await query(
        `UPDATE pos_devices SET last_seen_at = NOW(), label = COALESCE(NULLIF($2, ''), label) WHERE device_key = $1`,
        [deviceKey, label]
      );
      const row = existing.rows[0];
      const lastSequence = await getLastSequenceForCode(row.code);
      return res.json({
        deviceKey: row.device_key,
        code: row.code,
        label: label || row.label,
        lastSequence,
      });
    }

    for (let attempt = 0; attempt < 20; attempt++) {
      const { rows: allDevices } = await query(`SELECT code FROM pos_devices`);
      let maxCodeNum = 0;
      for (const d of allDevices) {
        const n = parseInt(d.code, 10);
        if (Number.isFinite(n) && n > maxCodeNum) maxCodeNum = n;
      }
      const nextCode = String(maxCodeNum + 1).padStart(2, '0');
      const inserted = await query(
        `INSERT INTO pos_devices (device_key, code, label)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING
         RETURNING device_key, code, label`,
        [deviceKey, nextCode, label]
      );
      if (inserted.rows.length > 0) {
        const row = inserted.rows[0];
        const lastSequence = await getLastSequenceForCode(row.code);
        return res.json({
          deviceKey: row.device_key,
          code: row.code,
          label: row.label,
          lastSequence,
        });
      }
      // If another request inserted the same deviceKey concurrently, return it
      const recheck = await query(
        `SELECT device_key, code, label FROM pos_devices WHERE device_key = $1`,
        [deviceKey]
      );
      if (recheck.rows.length > 0) {
        const row = recheck.rows[0];
        const lastSequence = await getLastSequenceForCode(row.code);
        return res.json({
          deviceKey: row.device_key,
          code: row.code,
          label: row.label,
          lastSequence,
        });
      }
    }

    res.status(503).json({ ok: false, error: 'Could not allocate device code' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
