const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { ensureD4Schema } = require('../lib/d4Schema');
const { roundQty4 } = require('../lib/stock');

const toClient = (r, isCashier = false) => {
  const item = {
    id: r.id, nameAr: r.name_ar, nameEn: r.name_en, unit: r.unit,
    minLevel: parseFloat(r.min_level || 0),
    warehouseQuantities: typeof r.warehouse_quantities === 'string'
      ? JSON.parse(r.warehouse_quantities || '{}')
      : (r.warehouse_quantities || {})
  };
  if (!isCashier) item.costPerUnit = parseFloat(r.cost_per_unit || 0);
  return item;
};

router.get('/', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const isCashier = req.user?.role === 'cashier' || Boolean(req.user?.hideCosts);
    const { rows } = await query('SELECT * FROM inventory_items ORDER BY name_ar');
    res.json(rows.map(r => toClient(r, isCashier)));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const { id, nameAr, nameEn, unit, minLevel, costPerUnit, warehouseQuantities } = req.body;
    const saved = await withTransaction(async tx => {
      const existing = await tx.query('SELECT * FROM inventory_items WHERE id=$1 FOR UPDATE', [id]);
      if (existing.rows.length > 0) {
        await tx.query(
          'UPDATE inventory_items SET name_ar=$2, name_en=$3, unit=$4, min_level=$5, cost_per_unit=$6, updated_at=NOW() WHERE id=$1',
          [id, nameAr, nameEn, unit, minLevel || 0, costPerUnit || 0]
        );
      } else {
        const wq = warehouseQuantities || {};
        await tx.query(
          `INSERT INTO inventory_items (id, name_ar, name_en, unit, min_level, cost_per_unit, warehouse_quantities)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, nameAr, nameEn, unit, minLevel || 0, costPerUnit || 0, JSON.stringify(wq)]
        );
        const dateStr = new Date().toISOString().slice(0, 10);
        for (const [whId, rawQty] of Object.entries(wq)) {
          const qty = roundQty4(rawQty || 0);
          if (qty === 0) continue;
          await tx.query(
            `INSERT INTO stock_movements (id, item_id, warehouse_id, type, quantity, delta, unit_cost, user_id, date, notes)
             VALUES ($1,$2,$3,'opening',$4,$4,$5,$6,$7,'رصيد افتتاحي')`,
            [`sm-open-${id}-${whId}-${crypto.randomUUID().slice(0, 6)}`, id, whId, qty, costPerUnit || 0, req.user?.id || null, dateStr]
          );
        }
      }
      const { rows } = await tx.query('SELECT * FROM inventory_items WHERE id=$1', [id]);
      return toClient(rows[0], false);
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const { nameAr, nameEn, unit, minLevel, costPerUnit } = req.body;
    const { rows } = await query(
      `UPDATE inventory_items SET name_ar=$2, name_en=$3, unit=$4, min_level=$5, cost_per_unit=$6, updated_at=NOW() WHERE id=$1 RETURNING *`,
      [req.params.id, nameAr, nameEn, unit, minLevel || 0, costPerUnit || 0]
    );
    res.json(rows[0] ? toClient(rows[0], false) : { ...req.body, id: req.params.id });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM inventory_items WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
