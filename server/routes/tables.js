const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { ensureColumns } = require('../columns');
const { HttpError } = require('../lib/authCore');
const { roundMoney } = require('../lib/money');
const { ensureD3Schema } = require('../lib/d3Schema');

router.use((_req, _res, next) => {
  ensureColumns('tables', { tab: 'JSONB' })
    .then(() => ensureD3Schema())
    .then(() => next(), next);
});

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

const toClient = r => ({
  id: r.id,
  name: r.name,
  capacity: r.capacity,
  status: r.status,
  x: r.x,
  y: r.y,
  tab: parseJson(r.tab, null),
});

function collectExistingTabLines(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const tab = parseJson(row?.tab, null);
    if (!tab || !Array.isArray(tab.batches)) continue;
    for (const b of tab.batches) {
      for (const l of b?.lines || []) {
        if (l && typeof l.lineId === 'string' && l.lineId.trim()) {
          map.set(l.lineId.trim(), l);
        }
      }
    }
  }
  return map;
}

/**
 * B1-R3-1 & B1-R3-2: Server is the sole authority for table tab line prices and stable lineIds.
 * - Existing lines (matching lineId + item/variant/addons identity on server) keep their stored price (B1-R2-5).
 * - New lines are always priced from `menu_items`, ignoring any client-supplied price.
 */
async function sanitizeAndPriceTab(tx, incomingTab, existingLineMap) {
  if (incomingTab === null || incomingTab === undefined) return null;
  if (typeof incomingTab !== 'object' || !Array.isArray(incomingTab.batches)) {
    throw new HttpError(422, 'VALIDATION', 'بيانات حساب الطاولة غير صالحة');
  }

  const { rows: menuRows } = await tx.query('SELECT * FROM menu_items');
  const menuMap = new Map(menuRows.map(m => [m.id, m]));
  const usedLineIds = new Set();
  const sanitizedBatches = [];

  for (let bi = 0; bi < incomingTab.batches.length; bi++) {
    const b = incomingTab.batches[bi];
    if (!b || typeof b !== 'object') continue;
    const batchId = (typeof b.id === 'string' && b.id.trim()) ? b.id.trim() : `b-${Date.now()}-${bi}`;
    const rawLines = Array.isArray(b.lines) ? b.lines : [];
    const sanitizedLines = [];

    for (let li = 0; li < rawLines.length; li++) {
      const l = rawLines[li];
      if (!l || typeof l !== 'object') continue;
      const menuItemId = String(l.menuItemId || l.id || '').trim();
      if (!menuItemId) {
        throw new HttpError(422, 'VALIDATION', 'معرّف الصنف مطلوب في حساب الطاولة');
      }
      const qty = Number(l.quantity ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new HttpError(422, 'VALIDATION', 'كمية الصنف غير صالحة');
      }

      let lineId = (typeof l.lineId === 'string' && l.lineId.trim()) ? l.lineId.trim() : `${batchId}:${li}`;
      if (usedLineIds.has(lineId)) {
        lineId = `${lineId}:${crypto.randomUUID().slice(0, 8)}`;
      }
      usedLineIds.add(lineId);

      const incomingVariantId = l.selectedVariant?.id ? String(l.selectedVariant.id) : '';
      const incomingAddonIds = Array.isArray(l.selectedAddons)
        ? l.selectedAddons.map(a => String(a?.id || a || '')).filter(Boolean).sort()
        : [];

      const prev = existingLineMap?.get(lineId);
      if (prev) {
        const prevMenuId = String(prev.menuItemId || prev.id || '');
        const prevVariantId = prev.selectedVariant?.id ? String(prev.selectedVariant.id) : '';
        const prevAddonIds = Array.isArray(prev.selectedAddons)
          ? prev.selectedAddons.map(a => String(a?.id || a || '')).filter(Boolean).sort()
          : [];
        if (
          prevMenuId === menuItemId &&
          prevVariantId === incomingVariantId &&
          prevAddonIds.join(',') === incomingAddonIds.join(',')
        ) {
          sanitizedLines.push({
            ...prev,
            id: prevMenuId,
            menuItemId: prevMenuId,
            lineId,
            quantity: qty,
            notes: typeof l.notes === 'string' ? l.notes.slice(0, 300) : (prev.notes || ''),
            image: '',
          });
          continue;
        }
      }

      const menuRow = menuMap.get(menuItemId);
      if (!menuRow) {
        throw new HttpError(422, 'VALIDATION', `الصنف غير موجود: ${menuItemId}`);
      }
      const variants = parseJson(menuRow.variants, []);
      const addons = parseJson(menuRow.addons, []);
      let unitPrice = parseFloat(menuRow.base_price || 0);
      let selectedVariant;
      if (incomingVariantId) {
        const foundVar = variants.find(v => String(v.id) === incomingVariantId);
        if (!foundVar) {
          throw new HttpError(422, 'VALIDATION', 'الحجم غير صالح');
        }
        unitPrice = parseFloat(foundVar.price ?? unitPrice);
        selectedVariant = foundVar;
      }
      const selectedAddons = [];
      for (const aId of incomingAddonIds) {
        const foundAddon = addons.find(a => String(a.id) === aId);
        if (!foundAddon) {
          throw new HttpError(422, 'VALIDATION', 'الإضافة غير صالحة');
        }
        unitPrice = roundMoney(unitPrice + parseFloat(foundAddon.price || 0));
        selectedAddons.push(foundAddon);
      }
      unitPrice = roundMoney(unitPrice);

      sanitizedLines.push({
        id: menuItemId,
        menuItemId,
        lineId,
        nameAr: menuRow.name_ar,
        nameEn: menuRow.name_en,
        basePrice: roundMoney(parseFloat(menuRow.base_price || 0)),
        categoryId: menuRow.category_id || '',
        available: Boolean(menuRow.available),
        image: '',
        quantity: qty,
        ...(selectedVariant ? { selectedVariant } : {}),
        selectedAddons,
        notes: typeof l.notes === 'string' ? l.notes.slice(0, 300) : '',
        totalItemPrice: unitPrice,
      });
    }

    if (sanitizedLines.length > 0) {
      sanitizedBatches.push({
        id: batchId,
        sentAt: b.sentAt || new Date().toISOString(),
        status: b.status || 'pending',
        lines: sanitizedLines,
      });
    }
  }

  if (sanitizedBatches.length === 0) return null;
  return {
    openedAt: incomingTab.openedAt || new Date().toISOString(),
    batches: sanitizedBatches,
  };
}

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM tables ORDER BY name');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const { id, name, capacity, status, x, y, tab } = req.body;
    const saved = await withTransaction(async tx => {
      const pricedTab = tab ? await sanitizeAndPriceTab(tx, tab, new Map()) : null;
      await tx.query(
        'INSERT INTO tables (id, name, capacity, status, x, y, tab) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET name=$2, capacity=$3, status=$4, x=$5, y=$6, updated_at=NOW()',
        [id, name, capacity || 4, status || 'available', x ?? null, y ?? null, pricedTab ? JSON.stringify(pricedTab) : null]
      );
      const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1', [id]);
      return rows[0] ? toClient(rows[0]) : { ...req.body, tab: pricedTab };
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { name, capacity, status, x, y } = req.body;
    const saved = await withTransaction(async tx => {
      const { rows: existingRows } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [req.params.id]);
      await tx.query(
        'UPDATE tables SET name=$2, capacity=$3, status=$4, x=$5, y=$6, updated_at=NOW() WHERE id=$1',
        [req.params.id, name, capacity || 4, status || 'available', x ?? null, y ?? null]
      );
      // Only a client that knows about open bills sends this key, so an older one can never wipe a bill.
      if ('tab' in req.body) {
        const { rows: openRows } = await tx.query('SELECT id, tab FROM tables WHERE tab IS NOT NULL');
        const existingLineMap = collectExistingTabLines([...existingRows, ...openRows]);
        const pricedTab = await sanitizeAndPriceTab(tx, req.body.tab, existingLineMap);
        await tx.query(
          'UPDATE tables SET tab=$2, updated_at=NOW() WHERE id=$1',
          [req.params.id, pricedTab ? JSON.stringify(pricedTab) : null]
        );
      }
      const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1', [req.params.id]);
      return rows[0] ? toClient(rows[0]) : { ...req.body, id: req.params.id };
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM tables WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
