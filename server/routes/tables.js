const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { ensureColumns } = require('../columns');
const { HttpError } = require('../lib/authCore');
const { roundMoney } = require('../lib/money');
const { ensureD3Schema } = require('../lib/d3Schema');
const { writeAudit } = require('../lib/userAuth');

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
      let remainingNewQty = qty;
      if (prev) {
        const prevMenuId = String(prev.menuItemId || prev.id || '');
        const prevVariantId = prev.selectedVariant?.id ? String(prev.selectedVariant.id) : '';
        const prevAddonIds = Array.isArray(prev.selectedAddons)
          ? prev.selectedAddons.map(a => String(a?.id || a || '')).filter(Boolean).sort()
          : [];
        const prevQty = Number(prev.quantity || 0);
        if (
          prevMenuId === menuItemId &&
          prevVariantId === incomingVariantId &&
          prevAddonIds.join(',') === incomingAddonIds.join(',')
        ) {
          // B1-R4-1: Keep original quantity (up to prevQty) at stored price; any increase is priced at current menu price as a new line
          const keptQty = Math.min(qty, prevQty);
          if (keptQty > 0) {
            sanitizedLines.push({
              ...prev,
              id: prevMenuId,
              menuItemId: prevMenuId,
              lineId,
              quantity: keptQty,
              notes: typeof l.notes === 'string' ? l.notes.slice(0, 300) : (prev.notes || ''),
              image: '',
            });
          }
          remainingNewQty = qty - keptQty;
          if (remainingNewQty <= 0) {
            continue;
          }
          lineId = `${lineId}:add:${crypto.randomUUID().slice(0, 8)}`;
          usedLineIds.add(lineId);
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
        quantity: remainingNewQty,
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
        // B1-R4-1: Only lines already stored on THIS table may keep their stored price;
        // copying a lineId from another table cannot inherit its old price.
        const existingLineMap = collectExistingTabLines(existingRows);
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

router.post('/transfer', async (req, res, next) => {
  try {
    const { fromId, toId, mode = 'transfer' } = req.body || {};
    if (!fromId || !toId || fromId === toId) {
      throw new HttpError(422, 'VALIDATION', 'يجب اختيار طاولتين مختلفتين');
    }
    if (mode !== 'transfer' && mode !== 'merge') {
      throw new HttpError(422, 'VALIDATION', 'نوع العملية غير صالح');
    }
    const result = await withTransaction(async tx => {
      const sortedIds = [String(fromId), String(toId)].sort();
      const locked = new Map();
      for (const tid of sortedIds) {
        const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [tid]);
        if (!rows[0]) throw new HttpError(422, 'VALIDATION', 'الطاولة غير موجودة');
        locked.set(tid, toClient(rows[0]));
      }
      const from = locked.get(String(fromId));
      const to = locked.get(String(toId));
      const fromHasTab = Boolean(from.tab?.batches?.some(b => (b.lines || []).length > 0));
      const toHasTab = Boolean(to.tab?.batches?.some(b => (b.lines || []).length > 0));
      if (!fromHasTab) throw new HttpError(409, 'NO_TAB', 'لا يوجد حساب مفتوح على الطاولة المصدر');
      if (mode === 'transfer' && (to.status === 'occupied' || toHasTab)) {
        throw new HttpError(409, 'TARGET_BUSY', 'الطاولة المختارة مشغولة');
      }
      const nextToTab = mode === 'merge' && toHasTab
        ? {
            openedAt: (to.tab.openedAt <= from.tab.openedAt) ? to.tab.openedAt : from.tab.openedAt,
            batches: [...(to.tab.batches || []), ...(from.tab.batches || [])],
          }
        : from.tab;
      await tx.query("UPDATE tables SET status='available', tab=NULL, updated_at=NOW() WHERE id=$1", [from.id]);
      await tx.query("UPDATE tables SET status='occupied', tab=$2, updated_at=NOW() WHERE id=$1", [to.id, JSON.stringify(nextToTab)]);
      const { rows: fRows } = await tx.query('SELECT * FROM tables WHERE id=$1', [from.id]);
      const { rows: tRows } = await tx.query('SELECT * FROM tables WHERE id=$1', [to.id]);
      return { from: toClient(fRows[0]), to: toClient(tRows[0]) };
    });
    res.json(result);
  } catch (e) { next(e); }
});

router.post('/:id/void-line', async (req, res, next) => {
  try {
    const { lineId, reason } = req.body || {};
    if (!lineId || typeof lineId !== 'string' || !lineId.trim()) {
      throw new HttpError(422, 'VALIDATION', 'معرّف السطر مطلوب', { lineId: 'مطلوب' });
    }
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      throw new HttpError(422, 'VALIDATION', 'سبب الإلغاء إجباري', { reason: 'مطلوب' });
    }
    const cleanReason = reason.trim().slice(0, 300);
    const updated = await withTransaction(async tx => {
      const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'الطاولة غير موجودة');
      const tab = parseJson(rows[0].tab, null);
      if (!tab || !Array.isArray(tab.batches)) {
        throw new HttpError(409, 'NO_TAB', 'لا يوجد حساب مفتوح على الطاولة');
      }
      let foundLine = null;
      const now = new Date().toISOString();
      for (const b of tab.batches) {
        for (const l of b.lines || []) {
          if (l.lineId === lineId.trim() && !l.voided) {
            l.voided = true;
            l.voidReason = cleanReason;
            l.voidedAt = now;
            l.voidedBy = req.user.name || req.user.username || req.user.id;
            foundLine = l;
            break;
          }
        }
        if (foundLine) break;
      }
      if (!foundLine) {
        throw new HttpError(404, 'LINE_NOT_FOUND', 'السطر غير موجود أو ملغي بالفعل');
      }
      const hasActive = tab.batches.some(b => (b.lines || []).some(l => !l.voided && l.quantity > 0));
      const nextStatus = hasActive ? 'occupied' : 'available';
      await tx.query(
        'UPDATE tables SET status=$2, tab=$3, updated_at=NOW() WHERE id=$1',
        [req.params.id, nextStatus, JSON.stringify(tab)]
      );
      await writeAudit(tx, req.user, 'table.void_line', 'table', req.params.id, {
        lineId: lineId.trim(),
        menuItemId: foundLine.menuItemId || foundLine.id,
        quantity: foundLine.quantity,
        unitPrice: foundLine.totalItemPrice,
        reason: cleanReason,
      });
      const { rows: afterRows } = await tx.query('SELECT * FROM tables WHERE id=$1', [req.params.id]);
      return toClient(afterRows[0]);
    });
    res.json(updated);
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM tables WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
