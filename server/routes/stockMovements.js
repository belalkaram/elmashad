const router = require('express').Router();
const { query } = require('../db');
const { ensureD4Schema } = require('../lib/d4Schema');

const toClient = r => {
  const delta = parseFloat(r.delta ?? r.quantity ?? 0);
  return {
    id: r.id,
    itemId: r.item_id,
    warehouseId: r.warehouse_id,
    type: r.type,
    quantity: delta,
    delta,
    unitCost: parseFloat(r.unit_cost || 0),
    referenceId: r.reference_id || null,
    userId: r.user_id || null,
    date: r.date,
    notes: r.notes,
    createdAt: r.created_at,
  };
};

router.get('/', async (_req, res, next) => {
  try {
    await ensureD4Schema();
    const { rows } = await query('SELECT * FROM stock_movements ORDER BY date DESC, created_at DESC');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

module.exports = router;
