const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { writeAudit } = require('../lib/userAuth');
const { ensureD3Schema } = require('../lib/d3Schema');
const { HttpError } = require('../lib/authCore');
const { normalizeBarcode } = require('../../core/barcode.mjs');

router.use((_req, _res, next) => { ensureD3Schema().then(() => next(), next); });

const toClient = (r, isCashier = false) => {
  const item = {
    id: r.id, nameAr: r.name_ar, nameEn: r.name_en, basePrice: parseFloat(r.base_price),
    categoryId: r.category_id, image: r.image || '',
    barcode: r.barcode || '',
    available: r.available, variants: r.variants || [], addons: r.addons || [], recipe: r.recipe || []
  };
  if (!isCashier) item.cost = parseFloat(r.cost);
  return item;
};

async function checkUniqueBarcode(barcode, excludeId) {
  const norm = normalizeBarcode(barcode);
  if (!norm) return null;
  const { rows } = await query('SELECT id FROM menu_items WHERE barcode=$1 AND id<>$2', [norm, excludeId || '']);
  if (rows.length > 0) {
    throw new HttpError(409, 'DUPLICATE_BARCODE', 'الباركود مستخدم بالفعل لصنف آخر', { barcode: 'مكرر' });
  }
  return norm;
}

router.get('/', async (req, res, next) => {
  try {
    const isCashier = req.user?.role === 'cashier' || Boolean(req.user?.hideCosts);
    const { rows } = await query('SELECT * FROM menu_items ORDER BY name_ar');
    res.json(rows.map(r => toClient(r, isCashier)));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const { id, nameAr, nameEn, basePrice, cost, categoryId, image, available, variants, addons, recipe, barcode } = req.body;
    const cleanBarcode = await checkUniqueBarcode(barcode, id);
    await query(
      `INSERT INTO menu_items (id, name_ar, name_en, base_price, cost, category_id, image, available, variants, addons, recipe, barcode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO UPDATE SET name_ar=$2, name_en=$3, base_price=$4, cost=$5, category_id=$6, image=$7, available=$8, variants=$9, addons=$10, recipe=$11, barcode=$12, updated_at=NOW()`,
      [id, nameAr, nameEn, basePrice, cost, categoryId, image || '', available !== false,
       JSON.stringify(variants || []), JSON.stringify(addons || []), JSON.stringify(recipe || []), cleanBarcode]
    );
    res.json({ ...req.body, barcode: cleanBarcode || '' });
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { nameAr, nameEn, basePrice, cost, categoryId, image, available, variants, addons, recipe, barcode } = req.body;
    const cleanBarcode = await checkUniqueBarcode(barcode, req.params.id);
    await query(
      `UPDATE menu_items SET name_ar=$2, name_en=$3, base_price=$4, cost=$5, category_id=$6, image=$7, available=$8, variants=$9, addons=$10, recipe=$11, barcode=$12, updated_at=NOW() WHERE id=$1`,
      [req.params.id, nameAr, nameEn, basePrice, cost, categoryId, image || '', available !== false,
       JSON.stringify(variants || []), JSON.stringify(addons || []), JSON.stringify(recipe || []), cleanBarcode]
    );
    res.json({ ...req.body, id: req.params.id, barcode: cleanBarcode || '' });
  } catch (e) { next(e); }
});

// The sales screen's long press: changes nothing but whether the item can be sold.
router.put('/:id/availability', async (req, res, next) => {
  try {
    const { available } = req.body || {};
    if (typeof available !== 'boolean') {
      throw new HttpError(422, 'VALIDATION', 'حالة الصنف غير صالحة', { available: 'مطلوب' });
    }
    await withTransaction(async tx => {
      const { rows } = await tx.query('UPDATE menu_items SET available=$2, updated_at=NOW() WHERE id=$1 RETURNING name_ar', [req.params.id, available]);
      if (!rows.length) throw new HttpError(404, 'NOT_FOUND', 'الصنف غير موجود');
      await writeAudit(tx, req.user, 'menu.availability', 'menu_item', req.params.id, { nameAr: rows[0].name_ar, available });
    });
    res.json({ id: req.params.id, available });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM menu_items WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
