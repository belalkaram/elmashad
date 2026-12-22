const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { addMoney, subMoney, mulMoney, roundMoney, roundCost4 } = require('../lib/money');
const { requireString, optionalString, requireArray, requirePositiveNumber, requireNumber, requireEnum } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD4Schema } = require('../lib/d4Schema');
const { notify, money, moneyEn, payment, stockLowEvent } = require('../lib/notify');
const { lockInventoryItems, applyStockDelta, stockAlerts, totalWarehouseQty, recomputeWeightedCost, roundQty4 } = require('../lib/stock');

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

const toClient = r => ({
  id: r.id,
  supplierId: r.supplier_id,
  supplierName: r.supplier_name,
  warehouseId: r.warehouse_id,
  invoiceNumber: r.invoice_number,
  date: r.date,
  items: parseJson(r.items, []),
  totalAmount: parseFloat(r.total_amount || 0),
  paymentMethod: r.payment_method,
  status: r.status || 'completed',
  voidReason: r.void_reason || undefined,
  voidedAt: r.voided_at || undefined,
  notes: r.notes,
  performedBy: parseJson(r.performed_by, null),
});

router.get('/', async (_req, res, next) => {
  try {
    await ensureD4Schema();
    const { rows } = await query('SELECT * FROM purchases ORDER BY date DESC');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const d = req.body || {};
    const id = requireString(d.id || `pur-${crypto.randomUUID()}`, 'id');
    const warehouseId = requireString(d.warehouseId, 'warehouseId');
    const invoiceNumber = optionalString(d.invoiceNumber, 'invoiceNumber', { max: 100 }) || id;
    const paymentMethod = requireEnum(d.paymentMethod || 'cash', 'paymentMethod', ['cash', 'instapay', 'credit']);
    const supplierId = paymentMethod === 'credit'
      ? requireString(d.supplierId, 'supplierId')
      : optionalString(d.supplierId, 'supplierId', { max: 100 });
    const rawItems = requireArray(d.items, 'items', { min: 1 });
    const dateStr = (optionalString(d.date, 'date', { max: 40 }) || new Date().toISOString()).slice(0, 10);
    const notes = optionalString(d.notes, 'notes', { max: 400 }) || null;
    const events = [];

    const result = await withTransaction(async tx => {
      return withIdempotency(tx, { id: `purchase:${id}`, kind: 'purchases.create', payload: d }, async () => {
        const whRes = await tx.query('SELECT id FROM warehouses WHERE id=$1', [warehouseId]);
        if (!whRes.rows.length) {
          throw new HttpError(422, 'VALIDATION', 'المخزن غير موجود', { warehouseId: 'غير موجود' });
        }

        let supplierRow = null;
        if (supplierId) {
          const sRes = await tx.query('SELECT * FROM suppliers WHERE id=$1 FOR UPDATE', [supplierId]);
          if (!sRes.rows.length) {
            throw new HttpError(422, 'VALIDATION', 'المورد غير موجود', { supplierId: 'غير موجود' });
          }
          supplierRow = sRes.rows[0];
        }

        const parsedItems = rawItems.map((it, idx) => {
          const itemId = requireString(it?.inventoryItemId || it?.itemId, `items[${idx}].inventoryItemId`);
          const qty = roundQty4(requirePositiveNumber(it?.quantity, `items[${idx}].quantity`));
          const unitCost = roundCost4(requireNumber(it?.cost ?? it?.unitCost, `items[${idx}].cost`, { min: 0 }));
          return { inventoryItemId: itemId, quantity: qty, cost: unitCost, total: roundMoney(mulMoney(unitCost, qty)) };
        });

        const invMap = await lockInventoryItems(tx, parsedItems.map(it => it.inventoryItemId));
        let totalAmount = 0;
        const normalizedItems = [];

        for (let i = 0; i < parsedItems.length; i++) {
          const line = parsedItems[i];
          const invRow = invMap.get(line.inventoryItemId);
          if (!invRow) {
            throw new HttpError(422, 'VALIDATION', `الصنف غير موجود بالمخزون: ${line.inventoryItemId}`, { [`items[${i}].inventoryItemId`]: 'غير موجود' });
          }
          const existingTotal = totalWarehouseQty(invRow.warehouse_quantities);
          const oldCost = parseFloat(invRow.cost_per_unit || 0);
          const newCost = recomputeWeightedCost(existingTotal, oldCost, line.quantity, line.cost);

          await tx.query('UPDATE inventory_items SET cost_per_unit=$2, updated_at=NOW() WHERE id=$1', [invRow.id, newCost]);
          invRow.cost_per_unit = newCost;

          await applyStockDelta(tx, {
            itemRow: invRow,
            itemId: invRow.id,
            warehouseId,
            delta: line.quantity,
            type: 'purchase',
            unitCost: line.cost,
            referenceId: id,
            userId: req.user.id,
            notes: `فاتورة شراء ${invoiceNumber}`,
            dateStr,
          });

          totalAmount = addMoney(totalAmount, line.total);
          normalizedItems.push({ ...line, nameAr: invRow.name_ar, nameEn: invRow.name_en, newCostPerUnit: newCost });
        }

        const performedBy = { id: req.user.id, username: req.user.username, name: req.user.name, role: req.user.role };
        await tx.query(
          `INSERT INTO purchases (id, supplier_id, supplier_name, warehouse_id, invoice_number, date, items, total_amount, payment_method, status, notes, performed_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'completed',$10,$11)`,
          [id, supplierId || null, supplierRow?.name || d.supplierName || null, warehouseId, invoiceNumber, dateStr, JSON.stringify(normalizedItems), totalAmount, paymentMethod, notes, JSON.stringify(performedBy)]
        );

        if (paymentMethod === 'credit') {
          const newBalance = addMoney(parseFloat(supplierRow.balance || 0), totalAmount);
          await tx.query('UPDATE suppliers SET balance=$2, updated_at=NOW() WHERE id=$1', [supplierId, newBalance]);
          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
             VALUES ($1,'supplier',$2,'purchase',$3,$4,$5,$6,$7)`,
            [`pl-pur-${id}`, supplierId, totalAmount, newBalance, id, `مشتريات آجل ${invoiceNumber}`, req.user.id]
          );
        } else {
          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, is_legacy)
             VALUES ($1,'expense','purchases',$2,$3,$4,$5,$6,$7,false)`,
            [`tr-pur-${id}`, totalAmount, dateStr, `مشتريات ${invoiceNumber}`, id, JSON.stringify(performedBy), paymentMethod]
          );
        }

        await writeAudit(tx, req.user, 'purchase.create', 'purchase', id, {
          invoiceNumber,
          warehouseId,
          totalAmount,
          paymentMethod,
        });

        const [payAr, payEn] = payment(paymentMethod);
        events.push({
          kind: 'purchase_new', ref: id, type: 'info',
          titleAr: `فاتورة شراء: ${money(totalAmount)}`, titleEn: `Purchase: ${moneyEn(totalAmount)}`,
          messageAr: `رقم ${invoiceNumber} (${payAr})${supplierRow ? ` من ${supplierRow.name}` : ''}`,
          messageEn: `No. ${invoiceNumber} (${payEn})${supplierRow ? ` from ${supplierRow.name}` : ''}`,
        });

        return {
          id,
          supplierId: supplierId || null,
          supplierName: supplierRow?.name || null,
          warehouseId,
          invoiceNumber,
          date: dateStr,
          items: normalizedItems,
          totalAmount,
          paymentMethod,
          status: 'completed',
          notes,
          performedBy,
        };
      });
    });

    await notify(req, events);
    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

router.post('/:id/void', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const purchaseId = req.params.id;
    const reason = requireString(req.body?.reason, 'reason');
    const events = [];

    const result = await withTransaction(async tx => {
      const { rows } = await tx.query('SELECT * FROM purchases WHERE id=$1 FOR UPDATE', [purchaseId]);
      const pur = rows[0];
      if (!pur) throw new HttpError(404, 'NOT_FOUND', 'فاتورة الشراء غير موجودة');
      if (pur.status === 'voided') {
        return {
          status: 200,
          body: { ok: true, id: pur.id, status: 'voided', voidReason: pur.void_reason, alreadyVoided: true },
        };
      }

      return withIdempotency(tx, { id: `purchase-void:${purchaseId}`, kind: 'purchases.void', payload: { purchaseId } }, async () => {
        const now = new Date().toISOString();
        const dateStr = now.slice(0, 10);
        const total = parseFloat(pur.total_amount || 0);
        const pm = String(pur.payment_method || 'cash').toLowerCase();

        await tx.query(
          "UPDATE purchases SET status='voided', void_reason=$2, voided_at=$3, voided_by=$4, updated_at=NOW() WHERE id=$1",
          [purchaseId, reason, now, req.user.id]
        );

        const { rows: movs } = await tx.query(
          "SELECT item_id, warehouse_id, delta, unit_cost FROM stock_movements WHERE reference_id=$1 AND type='purchase' ORDER BY item_id ASC",
          [purchaseId]
        );
        if (movs.length > 0) {
          const invMap = await lockInventoryItems(tx, movs.map(m => m.item_id));
          for (const m of movs) {
            const invRow = invMap.get(m.item_id);
            if (!invRow) continue;
            const revDelta = roundQty4(-parseFloat(m.delta ?? m.quantity ?? 0));
            if (revDelta === 0) continue;
            await applyStockDelta(tx, {
              itemRow: invRow,
              itemId: m.item_id,
              warehouseId: m.warehouse_id,
              delta: revDelta,
              type: 'purchase_void',
              unitCost: parseFloat(m.unit_cost || 0),
              referenceId: purchaseId,
              userId: req.user.id,
              notes: `إلغاء شراء: ${reason}`,
              dateStr,
            });
          }
          events.push(stockLowEvent(`pv-${purchaseId}`, stockAlerts(invMap)));
        }

        if (pm === 'credit' && pur.supplier_id) {
          const sRes = await tx.query('SELECT * FROM suppliers WHERE id=$1 FOR UPDATE', [pur.supplier_id]);
          if (sRes.rows[0]) {
            const newBal = subMoney(parseFloat(sRes.rows[0].balance || 0), total);
            await tx.query('UPDATE suppliers SET balance=$2, updated_at=NOW() WHERE id=$1', [pur.supplier_id, newBal]);
            await tx.query(
              `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
               VALUES ($1,'supplier',$2,'purchase_void',$3,$4,$5,$6,$7)`,
              [`pl-pur-void-${purchaseId}`, pur.supplier_id, -total, newBal, purchaseId, reason, req.user.id]
            );
          }
        } else {
          const account = pm === 'instapay' ? 'instapay' : 'cash';
          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, reversal_of, is_legacy)
             VALUES ($1,'income','purchase_void',$2,$3,$4,$5,$6,$7,$8,false)`,
            [
              `tr-pur-void-${purchaseId}`,
              total,
              dateStr,
              `إلغاء فاتورة شراء ${pur.invoice_number || purchaseId}: ${reason}`,
              purchaseId,
              JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role }),
              account,
              purchaseId,
            ]
          );
        }

        events.push({
          kind: 'purchase_void', ref: purchaseId, type: 'warning',
          titleAr: `إلغاء فاتورة شراء: ${money(total)}`, titleEn: `Purchase voided: ${moneyEn(total)}`,
          messageAr: `رقم ${pur.invoice_number || purchaseId}. السبب: ${reason}`, messageEn: `No. ${pur.invoice_number || purchaseId}. Reason: ${reason}`,
        });
        await writeAudit(tx, req.user, 'purchase.void', 'purchase', purchaseId, { reason, total, paymentMethod: pm }, { reason });
        return { ok: true, id: purchaseId, status: 'voided', voidReason: reason, voidedAt: now };
      });
    });

    await notify(req, events);
    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

module.exports = router;
