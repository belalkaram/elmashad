const crypto = require('crypto');
const router = require('express').Router();
const { withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { requireString, optionalString, requireArray, requirePositiveNumber, requireNumber } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD4Schema } = require('../lib/d4Schema');
const { notify, stockLowEvent } = require('../lib/notify');
const { lockInventoryItems, applyStockDelta, stockAlerts, parseWq, roundQty4 } = require('../lib/stock');

router.post('/transfer', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const itemId = requireString(d.itemId, 'itemId');
    const fromWarehouseId = requireString(d.fromWarehouseId, 'fromWarehouseId');
    const toWarehouseId = requireString(d.toWarehouseId, 'toWarehouseId');
    const quantity = roundQty4(requirePositiveNumber(d.quantity, 'quantity'));
    const note = optionalString(d.note, 'note', { max: 300 }) || 'تحويل بين المخازن';

    if (fromWarehouseId === toWarehouseId) {
      throw new HttpError(422, 'VALIDATION', 'لا يمكن التحويل لنفس المخزن', { toWarehouseId: 'نفس المخزن' });
    }
    const events = [];

    const result = await withTransaction(async tx => {
      return withIdempotency(tx, { id: `transfer:${id}`, kind: 'stock.transfer', payload: { id, itemId, fromWarehouseId, toWarehouseId, quantity, note } }, async () => {
        const invMap = await lockInventoryItems(tx, [itemId]);
        const itemRow = invMap.get(itemId);
        if (!itemRow) {
          throw new HttpError(404, 'NOT_FOUND', 'الصنف غير موجود');
        }
        const wq = parseWq(itemRow.warehouse_quantities);
        const available = Number(wq[fromWarehouseId] || 0);
        if (available < quantity) {
          throw new HttpError(422, 'INSUFFICIENT_STOCK', `الرصيد المتاح (${available}) غير كافٍ للتحويل (${quantity})`, { quantity: 'رصيد غير كافٍ' });
        }

        const unitCost = parseFloat(itemRow.cost_per_unit || 0);
        await applyStockDelta(tx, {
          itemRow,
          itemId,
          warehouseId: fromWarehouseId,
          delta: -quantity,
          type: 'transfer',
          unitCost,
          referenceId: id,
          userId: req.user.id,
          notes: `${note} (من)`,
        });
        await applyStockDelta(tx, {
          itemRow,
          itemId,
          warehouseId: toWarehouseId,
          delta: quantity,
          type: 'transfer',
          unitCost,
          referenceId: id,
          userId: req.user.id,
          notes: `${note} (إلى)`,
        });

        await writeAudit(tx, req.user, 'stock.transfer', 'inventory_item', itemId, {
          fromWarehouseId,
          toWarehouseId,
          quantity,
        });

        const { rows: whRows } = await tx.query('SELECT * FROM warehouses WHERE id=$1 OR id=$2', [fromWarehouseId, toWarehouseId]);
        const warehouse = whId => whRows.find(w => w.id === whId) || {};
        const from = warehouse(fromWarehouseId);
        const to = warehouse(toWarehouseId);
        const amount = `${quantity} ${itemRow.unit || ''}`.trim();
        events.push({
          kind: 'stock_transfer', ref: id, type: 'info',
          titleAr: `تحويل مخزون: ${itemRow.name_ar}`, titleEn: `Stock transfer: ${itemRow.name_en || itemRow.name_ar}`,
          messageAr: `${amount} من ${from.name || fromWarehouseId} إلى ${to.name || toWarehouseId}`,
          messageEn: `${amount} from ${from.name || fromWarehouseId} to ${to.name || toWarehouseId}`,
        });

        return { ok: true, id, itemId, fromWarehouseId, toWarehouseId, quantity, warehouseQuantities: itemRow.warehouse_quantities };
      });
    });

    await notify(req, events);
    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

router.post('/count', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const warehouseId = requireString(d.warehouseId, 'warehouseId');
    const reason = requireString(d.reason, 'reason');
    const rawItems = requireArray(d.items, 'items', { min: 1 });
    const events = [];

    const result = await withTransaction(async tx => {
      return withIdempotency(tx, { id: `count:${id}`, kind: 'stock.count', payload: { id, warehouseId, reason, items: rawItems } }, async () => {
        const parsed = rawItems.map((it, idx) => ({
          itemId: requireString(it?.itemId || it?.inventoryItemId, `items[${idx}].itemId`),
          actualQuantity: roundQty4(requireNumber(it?.actualQuantity, `items[${idx}].actualQuantity`, { min: 0 })),
        }));

        const invMap = await lockInventoryItems(tx, parsed.map(p => p.itemId));
        const adjustments = [];
        for (const p of parsed) {
          const itemRow = invMap.get(p.itemId);
          if (!itemRow) throw new HttpError(404, 'NOT_FOUND', `الصنف غير موجود: ${p.itemId}`);
          const wq = parseWq(itemRow.warehouse_quantities);
          const current = Number(wq[warehouseId] || 0);
          const delta = roundQty4(p.actualQuantity - current);
          if (delta !== 0) {
            await applyStockDelta(tx, {
              itemRow,
              itemId: p.itemId,
              warehouseId,
              delta,
              type: 'adjustment',
              unitCost: parseFloat(itemRow.cost_per_unit || 0),
              referenceId: id,
              userId: req.user.id,
              notes: reason,
            });
          }
          adjustments.push({ itemId: p.itemId, previous: current, actual: p.actualQuantity, delta });
        }

        await writeAudit(tx, req.user, 'stock.count', 'warehouse', warehouseId, { reason, adjustments }, { reason });
        const changed = adjustments.filter(a => a.delta !== 0);
        if (changed.length > 0) {
          const short = changed.filter(a => a.delta < 0).length;
          const sample = lang => changed.slice(0, 3).map(a => {
            const row = invMap.get(a.itemId);
            return `${lang === 'ar' ? row.name_ar : row.name_en || row.name_ar} ${a.delta > 0 ? '+' : ''}${a.delta}`;
          }).join(lang === 'ar' ? '، ' : ', ');
          events.push({
            kind: 'stock_count', ref: id, type: short ? 'warning' : 'info',
            titleAr: `فروق جرد في ${changed.length} صنف`, titleEn: `Stock count: ${changed.length} differences`,
            messageAr: `${sample('ar')}. السبب: ${reason}`, messageEn: `${sample('en')}. Reason: ${reason}`,
          });
        }
        events.push(stockLowEvent(`cnt-${id}`, stockAlerts(invMap)));
        return { ok: true, id, warehouseId, reason, adjustments };
      });
    });

    await notify(req, events);
    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

module.exports = router;
