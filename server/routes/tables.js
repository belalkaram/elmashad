const router = require('express').Router();
const { query } = require('../db');
const { ensureColumns } = require('../columns');

router.use((_req, _res, next) => { ensureColumns('tables', { tab: 'JSONB' }).then(() => next(), next); });

const toClient = r => ({
  id: r.id, name: r.name, capacity: r.capacity, status: r.status, x: r.x, y: r.y, tab: r.tab ?? null
});

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM tables ORDER BY name');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const { id, name, capacity, status, x, y, tab } = req.body;
    await query(
      'INSERT INTO tables (id, name, capacity, status, x, y, tab) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET name=$2, capacity=$3, status=$4, x=$5, y=$6, updated_at=NOW()',
      [id, name, capacity||4, status||'available', x??null, y??null, tab ? JSON.stringify(tab) : null]
    );
    res.json(req.body);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { name, capacity, status, x, y } = req.body;
    await query(
      'UPDATE tables SET name=$2, capacity=$3, status=$4, x=$5, y=$6, updated_at=NOW() WHERE id=$1',
      [req.params.id, name, capacity||4, status||'available', x??null, y??null]
    );
    // Only a client that knows about open bills sends this key, so an older one can never wipe a bill.
    if ('tab' in req.body) {
      await query('UPDATE tables SET tab=$2 WHERE id=$1', [req.params.id, req.body.tab ? JSON.stringify(req.body.tab) : null]);
    }
    res.json({ ...req.body, id: req.params.id });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM tables WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
