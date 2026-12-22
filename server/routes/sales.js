const crypto = require('crypto');
const router = require('express').Router();
const { withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { toPiasters, fromPiasters, addMoney, subMoney, mulMoney, roundMoney } = require('../lib/money');
const { requireString, optionalString, requireArray, requirePositiveNumber, requireEnum } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD3Schema } = require('../lib/d3Schema');
const { ensureD4Schema } = require('../lib/d4Schema');
const { ensureLoyaltySchema } = require('../lib/loyaltySchema');
const {
  isLoyaltyEnabled,
  getLoyaltySettings,
  getLatestLoyaltyRules,
  getCustomerGroupIds,
  expireCustomerPointsIfNeeded,
} = require('../lib/loyaltyService');
const { evaluateLoyalty } = require('../../core/loyalty/engine.mjs');
const { lockInventoryItems, applyStockDelta, stockAlerts, roundQty4 } = require('../lib/stock');
const { notify, money, moneyEn, payment, stockLowEvent } = require('../lib/notify');
const { hasTab, tabSignature, tabLines, removeBilledLinesFromTab } = require('../../core/tableTabs.mjs');
const { calcGamingSessionCharge } = require('../../core/salePayload.mjs');
const { businessDate } = require('../../core/businessDate.mjs');
const { computeDiscountAmount, exceedsCashierDiscountLimit } = require('../../core/discounts.mjs');
const { can } = require('../../core/permissions.mjs');

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

function isUniqueViolation(err) {
  const msg = String(err?.message || '');
  return (
    err?.code === '23505' ||
    err?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    err?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    msg.includes('UNIQUE constraint failed') ||
    msg.includes('duplicate key value')
  );
}

async function recalcShiftStats(tx, shiftId) {
  const { rows: shiftRows } = await tx.query('SELECT * FROM shifts WHERE id=$1', [shiftId]);
  const shift = shiftRows[0];
  if (!shift) return null;

  const { rows: salesRows } = await tx.query(
    "SELECT COALESCE(SUM(total), 0) AS total FROM orders WHERE shift_id=$1 AND status='completed'",
    [shiftId]
  );
  const netSales = roundMoney(parseFloat(salesRows[0]?.total || 0));

  if (shift.status === 'closed') {
    const { rows: movRows } = await tx.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM cash_movements WHERE shift_id=$1',
      [shiftId]
    );
    const expected = roundMoney(parseFloat(shift.start_balance || 0) + parseFloat(movRows[0]?.total || 0));
    const endBal = shift.end_balance !== null ? parseFloat(shift.end_balance) : expected;
    const variance = roundMoney(endBal - expected);
    await tx.query(
      `UPDATE shifts SET total_sales=$2, net_sales=$2, expected_balance=$3, variance=$4, modified_after_close=$5, updated_at=NOW() WHERE id=$1`,
      [shiftId, netSales, expected, variance, true]
    );
  } else {
    await tx.query(
      'UPDATE shifts SET total_sales=$2, net_sales=$2, updated_at=NOW() WHERE id=$1',
      [shiftId, netSales]
    );
  }
  return netSales;
}

router.post('/', async (req, res, next) => {
  try {
    await ensureLoyaltySchema();
    const loyaltyOn = await isLoyaltyEnabled();
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const orderNumber = requireString(d.orderNumber || id, 'orderNumber');
    const source = requireEnum(d.source || 'pos', 'source', ['pos', 'table', 'split', 'gaming']);
    const rawOrderType = requireEnum(d.orderType || (source === 'gaming' ? 'gaming' : 'takeaway'), 'orderType', ['takeaway', 'dine-in', 'dine_in', 'delivery', 'gaming']);
    const orderType = rawOrderType === 'dine_in' ? 'dine-in' : rawOrderType;
    const paymentMethod = requireEnum(d.payment?.method, 'payment.method', ['cash', 'instapay', 'credit']);
    const shiftId = requireString(d.shiftId, 'shiftId');
    const customerId = paymentMethod === 'credit'
      ? requireString(d.customerId, 'customerId')
      : optionalString(d.customerId, 'customerId', { max: 100 });
    const createdAt = optionalString(d.createdAt, 'createdAt', { max: 64 }) || new Date().toISOString();
    const createdAtMs = new Date(createdAt).getTime();
    if (Number.isNaN(createdAtMs) || createdAtMs > Date.now() + 5 * 60_000 || !/^\d{4}-\d{2}-\d{2}/.test(createdAt)) {
      throw new HttpError(422, 'VALIDATION', 'تاريخ الفاتورة غير صالح', { createdAt: 'تاريخ غير صالح' });
    }
    const isOfflineLate = (Date.now() - createdAtMs) > 120_000;
    const events = [];

    const result = await withTransaction(async tx => {
      return withIdempotency(tx, { id: `sale:${id}`, kind: 'sales.create', payload: d }, async () => {
        // Check orderNumber collision
        const numCheck = await tx.query('SELECT id FROM orders WHERE order_number=$1 AND id != $2', [orderNumber, id]);
        if (numCheck.rows.length > 0) {
          throw new HttpError(409, 'ORDER_NUMBER_CONFLICT', 'رقم الفاتورة مستخدم بالفعل', { orderNumber });
        }

        // Lock shift
        const shiftRes = await tx.query('SELECT * FROM shifts WHERE id=$1 FOR UPDATE', [shiftId]);
        if (!shiftRes.rows.length) {
          throw new HttpError(422, 'VALIDATION', 'الوردية غير موجودة', { shiftId: 'غير موجودة' });
        }
        const shiftRow = shiftRes.rows[0];
        if (req.user.role !== 'admin' && req.user.role !== 'manager' && shiftRow.user_id !== req.user.id) {
          throw new HttpError(403, 'FORBIDDEN', 'لا يمكنك البيع على وردية مستخدم آخر');
        }

        // Lock customer if credit or customerId provided
        let customerRow = null;
        if (customerId) {
          const custRes = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [customerId]);
          if (!custRes.rows.length) {
            throw new HttpError(422, 'VALIDATION', 'العميل غير موجود', { customerId: 'غير موجود' });
          }
          customerRow = custRes.rows[0];
        }

        let orderItems = [];
        let subtotal = 0;
        const rawDiscount = Number(d.discount ?? 0);
        if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
          throw new HttpError(422, 'VALIDATION', 'الخصم غير صالح', { discount: 'غير صالح' });
        }
        const discountType = d.discountType === 'percent' ? 'percent' : 'fixed';
        const rawDiscountValue = d.discountValue !== undefined && d.discountValue !== null ? Number(d.discountValue) : null;
        if (rawDiscountValue !== null && (!Number.isFinite(rawDiscountValue) || rawDiscountValue < 0)) {
          throw new HttpError(422, 'VALIDATION', 'قيمة الخصم غير صالحة', { discountValue: 'غير صالحة' });
        }
        const discountReason = optionalString(d.discountReason, 'discountReason', { max: 300 }) || null;
        let discount = roundMoney(rawDiscount);
        let loyaltyDiscount = 0;
        let pointsRedeemed = 0;
        let pointsRedeemValue = 0;
        let pointsEarned = 0;
        let loyaltyApplied = [];
        let loyaltyMismatch = false;
        let tax = 0;
        let serviceCharge = 0;
        let total = 0;
        let costTotal = 0;
        let offlinePriceOverrides = [];
        const recipeTotals = new Map();
        let salesWarehouseId = null;
        const stockWarnings = [];

        // Table lock, signature check & stored-tab line lookup (BEFORE pricing lines)
        let tableId = d.table?.id || d.tableId || null;
        let tableName = d.table?.name || d.tableName || null;
        let lockedTableObj = null;
        const tabLineById = new Map();
        const tabLinesList = [];
        if (tableId) {
          if (typeof d.table?.signature !== 'string') {
            throw new HttpError(422, 'VALIDATION', 'بصمة الطاولة مطلوبة', { 'table.signature': 'مطلوبة' });
          }
          const tRes = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [tableId]);
          const tableRow = tRes.rows[0];
          if (!tableRow) {
            throw new HttpError(422, 'VALIDATION', 'الطاولة غير موجودة', { 'table.id': 'غير موجودة' });
          }
          tableName = tableName || tableRow.name;
          const parsedTab = parseJson(tableRow.tab, null);
          lockedTableObj = { ...tableRow, tab: parsedTab };
          const currentSig = hasTab(lockedTableObj) ? tabSignature(lockedTableObj) : '';
          if (d.table.signature !== currentSig) {
            throw new HttpError(409, 'TABLE_CHANGED', 'تم تعديل حساب الطاولة من جهاز آخر');
          }
          if (hasTab(lockedTableObj)) {
            for (const b of lockedTableObj.tab.batches || []) {
              for (const tl of b.lines || []) {
                const tlAddons = (tl.selectedAddons || []).map(a => a.id).sort().join(',');
                const key = `${tl.menuItemId || tl.id}|${tl.selectedVariant?.id || ''}|${tlAddons}`;
                const entry = { tl, key, remainingQty: Number(tl.quantity || 0) };
                tabLinesList.push(entry);
                if (tl.lineId) {
                  tabLineById.set(tl.lineId, entry);
                }
              }
            }
          }
        }

        if (source === 'gaming') {
          const gamingSessionId = requireString(d.gamingSessionId, 'gamingSessionId');
          const gsRes = await tx.query('SELECT * FROM gaming_sessions WHERE id=$1 FOR UPDATE', [gamingSessionId]);
          const gs = gsRes.rows[0];
          if (!gs) {
            throw new HttpError(422, 'VALIDATION', 'جلسة اللعب غير موجودة', { gamingSessionId: 'غير موجودة' });
          }
          if (gs.status !== 'active') {
            throw new HttpError(409, 'SESSION_CLOSED', 'تم إنهاء هذه الجلسة بالفعل');
          }
          const endTime = d.endTime ? new Date(d.endTime) : new Date(createdAt);
          const hourlyRate = parseFloat(gs.hourly_rate || 0);
          const { durationMinutes, totalAmount } = calcGamingSessionCharge(gs.start_time, endTime, hourlyRate);
          let gsSubtotalPiasters = toPiasters(totalAmount);
          orderItems = [{
            id: gamingSessionId,
            nameAr: gs.device_name || 'جلسة ألعاب',
            nameEn: gs.device_name || 'Gaming Session',
            quantity: 1,
            unitPrice: totalAmount,
            totalItemPrice: totalAmount,
            lineTotal: totalAmount,
            durationMinutes,
          }];

          // 2.2-7: Include cafe items attached to this gaming session in the same single invoice
          const gsTab = parseJson(gs.tab, []);
          if (Array.isArray(gsTab) && gsTab.length > 0) {
            const { rows: menuRows } = await tx.query('SELECT * FROM menu_items');
            const menuMap = new Map(menuRows.map(m => [m.id, m]));
            for (const tl of gsTab) {
              const qty = Number(tl.quantity || 0);
              if (qty <= 0) continue;
              const unitPrice = roundMoney(Number(tl.totalItemPrice || 0));
              const lineP = toPiasters(mulMoney(unitPrice, qty));
              gsSubtotalPiasters += lineP;
              const mRow = menuMap.get(tl.menuItemId || tl.id);
              if (mRow) {
                const recipe = parseJson(mRow.recipe, []);
                const mult = Number(tl.selectedVariant?.recipeMultiplier ?? 1);
                for (const r of recipe) {
                  const invId = r?.inventoryItemId;
                  const rQty = Number(r?.quantity || 0);
                  if (!invId || rQty <= 0) continue;
                  const needed = roundQty4(rQty * qty * mult);
                  recipeTotals.set(invId, roundQty4((recipeTotals.get(invId) || 0) + needed));
                }
              }
              orderItems.push({
                id: tl.lineId || tl.id,
                menuItemId: tl.menuItemId || tl.id,
                nameAr: tl.nameAr || mRow?.name_ar || 'صنف',
                nameEn: tl.nameEn || mRow?.name_en || 'Item',
                quantity: qty,
                unitPrice,
                selectedVariant: tl.selectedVariant,
                selectedAddons: tl.selectedAddons || [],
                notes: tl.notes || '',
                totalItemPrice: unitPrice,
                lineTotal: fromPiasters(lineP),
              });
            }
          }

          subtotal = fromPiasters(gsSubtotalPiasters);
          if (rawDiscountValue !== null) {
            discount = computeDiscountAmount(subtotal, discountType, rawDiscountValue);
          }
          if (discount > subtotal) {
            throw new HttpError(422, 'VALIDATION', 'الخصم لا يمكن أن يتجاوز الإجمالي', { discount: 'أكبر من الإجمالي' });
          }
          if (req.user.role === 'cashier' && exceedsCashierDiscountLimit(subtotal, discount)) {
            throw new HttpError(403, 'DISCOUNT_LIMIT_EXCEEDED', 'الخصم يتجاوز حد الكاشير المسموح (10%)');
          }
          total = Math.max(0, subMoney(subtotal, discount));

          await tx.query(
            `UPDATE gaming_sessions
             SET status='completed', end_time=$2, duration_minutes=$3, total_amount=$4,
                 payment_method=$5, customer_id=$6, customer_name=$7, updated_at=NOW()
             WHERE id=$1`,
            [gamingSessionId, endTime.toISOString(), durationMinutes, total, paymentMethod, customerId || null, customerRow?.name || null]
          );
          if (gs.device_id) {
            await tx.query("UPDATE gaming_devices SET status='available', updated_at=NOW() WHERE id=$1", [gs.device_id]);
          }
        } else {
          const lines = requireArray(d.lines, 'lines', { min: 1 });
          const { rows: menuRows } = await tx.query('SELECT * FROM menu_items');
          const menuMap = new Map(menuRows.map(m => [m.id, m]));

          let subtotalPiasters = 0;
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i] || {};
            const requestedLineId = typeof line.lineId === 'string' && line.lineId.trim() ? line.lineId.trim() : null;
            const quantity = requirePositiveNumber(line.quantity ?? 1, `lines[${i}].quantity`);

            // B1-R3-2: If table has an open tab and lineId is provided, resolve exact stored tab line by lineId.
            let matchedTabEntry = null;
            if (requestedLineId && hasTab(lockedTableObj)) {
              matchedTabEntry = tabLineById.get(requestedLineId) || null;
              if (!matchedTabEntry || matchedTabEntry.remainingQty < quantity) {
                throw new HttpError(409, 'TABLE_CHANGED', 'تم تعديل حساب الطاولة من جهاز آخر');
              }
            }

            const menuItemId = requireString(
              line.menuItemId || line.id || (matchedTabEntry ? (matchedTabEntry.tl.menuItemId || matchedTabEntry.tl.id) : ''),
              `lines[${i}].menuItemId`
            );
            if (matchedTabEntry) {
              const tabMenuId = String(matchedTabEntry.tl.menuItemId || matchedTabEntry.tl.id || '');
              if (tabMenuId && tabMenuId !== menuItemId) {
                throw new HttpError(422, 'VALIDATION', 'بيانات سطر الطاولة غير متطابقة', { [`lines[${i}].lineId`]: 'غير متطابق' });
              }
            }
            const menuRow = menuMap.get(menuItemId);
            if (!menuRow) {
              throw new HttpError(422, 'VALIDATION', `الصنف غير موجود: ${menuItemId}`, { [`lines[${i}].menuItemId`]: 'غير موجود' });
            }
            const variants = parseJson(menuRow.variants, []);
            const addons = parseJson(menuRow.addons, []);

            let serverUnitPrice = parseFloat(menuRow.base_price || 0);
            let selectedVariant = null;
            const rawVariantId = line.variantId || line.selectedVariant?.id || (matchedTabEntry ? matchedTabEntry.tl.selectedVariant?.id : null);
            if (rawVariantId) {
              const found = variants.find(v => v.id === rawVariantId);
              if (!found) {
                throw new HttpError(422, 'VALIDATION', 'الحجم غير صالح', { [`lines[${i}].variantId`]: 'غير صالح' });
              }
              serverUnitPrice = parseFloat(found.price ?? serverUnitPrice);
              selectedVariant = found;
            }

            const addonIds = Array.isArray(line.addonIds)
              ? line.addonIds
              : (Array.isArray(line.selectedAddons)
                  ? line.selectedAddons.map(a => a?.id || a)
                  : (matchedTabEntry && Array.isArray(matchedTabEntry.tl.selectedAddons)
                      ? matchedTabEntry.tl.selectedAddons.map(a => a?.id || a)
                      : []));
            const selectedAddons = [];
            for (const aId of addonIds) {
              const found = addons.find(a => a.id === aId);
              if (!found) {
                throw new HttpError(422, 'VALIDATION', 'الإضافة غير صالحة', { [`lines[${i}].addonIds`]: 'غير صالحة' });
              }
              serverUnitPrice = roundMoney(serverUnitPrice + parseFloat(found.price || 0));
              selectedAddons.push(found);
            }

            const lineTabKey = `${menuItemId}|${selectedVariant?.id || ''}|${addonIds.slice().sort().join(',')}`;
            let effectiveUnitPrice = serverUnitPrice;
            let resolvedLineId = null;

            if (matchedTabEntry) {
              // B1-R2-5 & B1-R3-2: exact price from the stored tab line identified by lineId
              effectiveUnitPrice = roundMoney(Number(matchedTabEntry.tl.totalItemPrice));
              matchedTabEntry.remainingQty -= quantity;
              resolvedLineId = matchedTabEntry.tl.lineId;
            } else if (!requestedLineId && tabLinesList.length > 0) {
              // Legacy compatibility when lineId is omitted: match an unconsumed stored tab line sequentially
              const shownPiasters = (line.unitPriceShown !== undefined && line.unitPriceShown !== null)
                ? toPiasters(Number(line.unitPriceShown))
                : null;
              let legacyEntry = null;
              if (shownPiasters !== null) {
                legacyEntry = tabLinesList.find(
                  e => e.key === lineTabKey && e.remainingQty >= quantity && toPiasters(Number(e.tl.totalItemPrice)) === shownPiasters
                ) || null;
              }
              if (!legacyEntry) {
                legacyEntry = tabLinesList.find(e => e.key === lineTabKey && e.remainingQty >= quantity) || null;
              }
              if (legacyEntry) {
                effectiveUnitPrice = roundMoney(Number(legacyEntry.tl.totalItemPrice));
                legacyEntry.remainingQty -= quantity;
                resolvedLineId = legacyEntry.tl.lineId || null;
              }
            }

            if (!resolvedLineId && !matchedTabEntry && line.unitPriceShown !== undefined && line.unitPriceShown !== null) {
              const shown = Number(line.unitPriceShown);
              if (toPiasters(shown) !== toPiasters(serverUnitPrice)) {
                if (!isOfflineLate) {
                  throw new HttpError(409, 'PRICE_CHANGED', 'السعر تغير في القائمة، يرجى المراجعة والتأكيد', {
                    lineIndex: i,
                    menuItemId,
                    currentPrice: serverUnitPrice,
                    shownPrice: shown,
                  });
                }
                effectiveUnitPrice = roundMoney(shown);
                offlinePriceOverrides.push({ menuItemId, serverPrice: serverUnitPrice, shownPrice: effectiveUnitPrice });
              }
            }

            const lineTotalPiasters = toPiasters(mulMoney(effectiveUnitPrice, quantity));
            subtotalPiasters += lineTotalPiasters;

            const recipe = parseJson(menuRow.recipe, []);
            const recipeMultiplier = Number(selectedVariant?.recipeMultiplier ?? 1);
            for (const r of recipe) {
              const invId = r?.inventoryItemId;
              const rQty = Number(r?.quantity || 0);
              if (!invId || rQty <= 0) continue;
              const needed = roundQty4(rQty * quantity * recipeMultiplier);
              recipeTotals.set(invId, roundQty4((recipeTotals.get(invId) || 0) + needed));
            }

            orderItems.push({
              id: line.id || `${menuItemId}-${i}`,
              ...(resolvedLineId ? { lineId: resolvedLineId } : {}),
              menuItemId,
              nameAr: menuRow.name_ar,
              nameEn: menuRow.name_en,
              quantity,
              unitPrice: effectiveUnitPrice,
              selectedVariant,
              selectedAddons,
              notes: optionalString(line.note || line.notes, 'note', { max: 300 }) || '',
              totalItemPrice: effectiveUnitPrice,
              lineTotal: fromPiasters(lineTotalPiasters),
            });
          }

          subtotal = fromPiasters(subtotalPiasters);
          // Line-level discounts
          let lineDiscountsPiasters = 0;
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i] || {};
            if (line.discountValue !== undefined && line.discountValue !== null && Number(line.discountValue) > 0) {
              const lType = line.discountType === 'percent' ? 'percent' : 'fixed';
              const lDisc = computeDiscountAmount(orderItems[i].lineTotal, lType, Number(line.discountValue));
              lineDiscountsPiasters += toPiasters(lDisc);
              orderItems[i].discount = lDisc;
            }
          }
          const lineDiscounts = fromPiasters(lineDiscountsPiasters);

          // Batch L: Server-authoritative loyalty evaluation (S1: ignore client loyaltyDiscount; client sends { redeemPoints, rulesVersion } only)
          if (loyaltyOn && customerRow) {
            const loySettings = await getLoyaltySettings(tx);
            customerRow = await expireCustomerPointsIfNeeded(tx, customerRow, loySettings, createdAt, req.user.id);
            const loyRules = await getLatestLoyaltyRules(tx, { activeOnly: true });
            const groupIds = await getCustomerGroupIds(tx, customerRow.id);
            const reqRedeem = Number(d.loyalty?.redeemPoints || 0);
            if (isOfflineLate && reqRedeem > 0) {
              throw new HttpError(422, 'VALIDATION', 'استبدال النقاط متاح أونلاين فقط', { 'loyalty.redeemPoints': 'أونلاين فقط' });
            }

            const evalRes = evaluateLoyalty({
              rules: loyRules,
              settings: loySettings,
              customer: {
                id: customerRow.id,
                groupIds,
                ordersCount: Number(customerRow.orders_count || 0),
                totalSpent: parseFloat(customerRow.total_spent || 0),
                pointsBalance: Number(customerRow.points_balance || 0),
              },
              sale: { subtotal, source, at: createdAt },
              manualDiscount: addMoney(rawDiscount, lineDiscounts),
              manualDiscountType: rawDiscountValue !== null ? discountType : 'fixed',
              manualDiscountValue: rawDiscountValue !== null ? rawDiscountValue : null,
              redeemPoints: reqRedeem,
            });

            if (evalRes.errors.length > 0) {
              throw new HttpError(422, evalRes.errors[0].code || 'LOYALTY_ERROR', evalRes.errors[0].message, { loyalty: evalRes.errors[0].message });
            }

            loyaltyDiscount = evalRes.loyaltyDiscount;
            loyaltyApplied = evalRes.applied;
            pointsRedeemed = evalRes.redeemPoints;
            pointsRedeemValue = evalRes.redeemValue;
            pointsEarned = evalRes.pointsEarned;

            // L-Q8: offline loyalty discount mismatch -> record actual paid discount and flag loyalty_mismatch
            if (isOfflineLate && d.loyalty?.clientLoyaltyDiscount !== undefined && d.loyalty?.clientLoyaltyDiscount !== null) {
              const clientLoy = roundMoney(Number(d.loyalty.clientLoyaltyDiscount));
              if (toPiasters(clientLoy) !== toPiasters(loyaltyDiscount)) {
                loyaltyMismatch = true;
                loyaltyDiscount = Math.min(subtotal, Math.max(0, clientLoy));
              }
            }

            discount = roundMoney(addMoney(evalRes.manualDiscount, rawDiscountValue !== null ? lineDiscounts : 0));
            const afterLoyalty = Math.max(0, subMoney(subtotal, loyaltyDiscount));
            if (discount > afterLoyalty) {
              throw new HttpError(422, 'VALIDATION', 'الخصم لا يمكن أن يتجاوز الإجمالي', { discount: 'أكبر من الإجمالي' });
            }
            // L-Q4: Q7 10% cashier limit applies to MANUAL discount only
            if (discount > 0 && req.user.role !== 'admin' && !req.user.permissions?.superuser && !can(req.user.permissions, 'pos', 'discount')) {
              throw new HttpError(403, 'FORBIDDEN', 'غير مصرح بإضافة خصم يدوي لصلاحيات حسابك');
            }
            if (req.user.role === 'cashier' && exceedsCashierDiscountLimit(afterLoyalty, discount)) {
              throw new HttpError(403, 'DISCOUNT_LIMIT_EXCEEDED', 'الخصم يتجاوز حد الكاشير المسموح (10%)');
            }
            total = Math.max(0, subMoney(subMoney(afterLoyalty, discount), pointsRedeemValue));
          } else {
            if (rawDiscountValue !== null) {
              discount = computeDiscountAmount(subtotal, discountType, rawDiscountValue);
            }
            discount = roundMoney(addMoney(discount, lineDiscounts));
            if (discount > subtotal) {
              throw new HttpError(422, 'VALIDATION', 'الخصم لا يمكن أن يتجاوز الإجمالي', { discount: 'أكبر من الإجمالي' });
            }
            // Q7: Cashier manual discount capped at 10% of subtotal; higher requires admin/manager.
            if (discount > 0 && req.user.role !== 'admin' && !req.user.permissions?.superuser && !can(req.user.permissions, 'pos', 'discount')) {
              throw new HttpError(403, 'FORBIDDEN', 'غير مصرح بإضافة خصم يدوي لصلاحيات حسابك');
            }
            if (req.user.role === 'cashier' && exceedsCashierDiscountLimit(subtotal, discount)) {
              throw new HttpError(403, 'DISCOUNT_LIMIT_EXCEEDED', 'الخصم يتجاوز حد الكاشير المسموح (10%)');
            }
            total = Math.max(0, subMoney(subtotal, discount));
          }

          const sRes = await tx.query('SELECT data FROM app_settings WHERE id=1');
          const settings = parseJson(sRes.rows[0]?.data, {});
          salesWarehouseId = settings.salesWarehouseId || null;
          // Q3: tax and service charge are disabled across POS & dine-in.
          tax = 0;
          serviceCharge = 0;
        }

        const dateStr = businessDate(createdAt);

        if (recipeTotals.size > 0) {
          if (!salesWarehouseId) {
            const whRes = await tx.query('SELECT id FROM warehouses ORDER BY id LIMIT 1');
            salesWarehouseId = whRes.rows[0]?.id || 'wh-001';
          }
          const sortedIds = [...recipeTotals.keys()].sort();
          const invMap = await lockInventoryItems(tx, sortedIds);
          for (const invId of sortedIds) {
            const invRow = invMap.get(invId);
            if (!invRow) continue;
            const needed = recipeTotals.get(invId);
            const unitCost = parseFloat(invRow.cost_per_unit || 0);
            costTotal = roundMoney(costTotal + needed * unitCost);
            const res = await applyStockDelta(tx, {
              itemRow: invRow,
              itemId: invId,
              warehouseId: salesWarehouseId,
              delta: -needed,
              type: 'sale',
              unitCost,
              referenceId: id,
              userId: req.user.id,
              notes: `خصم بيع ${orderNumber}`,
              dateStr,
            });
            if (res && res.newQty < 0) {
              stockWarnings.push({ inventoryItemId: invId, warehouseId: salesWarehouseId, newQty: res.newQty });
            }
          }
          events.push(stockLowEvent(id, stockAlerts(invMap)));
        }

        // Update table state inside the same transaction
        if (tableId && lockedTableObj) {
          if (d.table?.split) {
            const after = removeBilledLinesFromTab(lockedTableObj, orderItems);
            if (!after.ok) {
              throw new HttpError(409, 'TABLE_CHANGED', 'تم تعديل حساب الطاولة من جهاز آخر');
            }
            const nextTabJson = after.value.tab ? JSON.stringify(after.value.tab) : null;
            await tx.query(
              'UPDATE tables SET status=$2, tab=$3, updated_at=NOW() WHERE id=$1',
              [tableId, after.value.status, nextTabJson]
            );
          } else {
            await tx.query("UPDATE tables SET status='available', tab=NULL, updated_at=NOW() WHERE id=$1", [tableId]);
          }
        }

        const performedBy = {
          id: req.user.id,
          username: req.user.username,
          name: req.user.name,
          role: req.user.role,
        };
        const amountReceived = paymentMethod === 'cash'
          ? roundMoney(Number(d.payment?.received ?? total))
          : total;
        const changeAmount = paymentMethod === 'cash'
          ? Math.max(0, roundMoney(subMoney(amountReceived, total)))
          : 0;

        // 2.2-8: Daily short call number (resets each Cairo business_date)
        const cnRes = await tx.query(
          'SELECT COALESCE(MAX(call_number), 0) AS max_cn FROM orders WHERE business_date=$1',
          [dateStr]
        );
        const callNumber = Number(cnRes.rows[0]?.max_cn || 0) + 1;

        try {
          await tx.query(
            `INSERT INTO orders (
               id, order_number, items, subtotal, discount, tax, service_charge, total,
               payment_method, amount_received, change_amount, customer_id, customer_name,
               type, status, table_id, table_name, created_at, completed_at, shift_id,
               performed_by, cost_total, business_date, source, kitchen_status, call_number, discount_reason,
               loyalty_discount, points_redeemed, points_redeem_value, points_earned, loyalty_applied, loyalty_mismatch,
               updated_at
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'completed',$15,$16,$17,$18,$19,$20,$21,$22,$23,'pending',$24,$25,
               $26,$27,$28,$29,$30,$31,NOW()
             )`,
            [
              id, orderNumber, JSON.stringify(orderItems), subtotal, discount, tax, serviceCharge, total,
              paymentMethod, amountReceived, changeAmount, customerId || null, customerRow?.name || d.customerName || null,
              orderType, tableId, tableName, createdAt, createdAt, shiftId,
              JSON.stringify(performedBy), costTotal, dateStr, source, callNumber, discountReason,
              loyaltyDiscount, pointsRedeemed, pointsRedeemValue, pointsEarned, JSON.stringify(loyaltyApplied), loyaltyMismatch,
            ]
          );
        } catch (err) {
          if (isUniqueViolation(err)) {
            throw new HttpError(409, 'ORDER_NUMBER_CONFLICT', 'رقم الفاتورة مستخدم بالفعل');
          }
          throw err;
        }

        // Batch L: Append-only loyalty_ledger + update customer counters inside same transaction
        if (customerRow) {
          let runningPts = Number(customerRow.points_balance || 0);
          if (loyaltyOn && pointsRedeemed > 0) {
            runningPts -= pointsRedeemed;
            await tx.query(
              `INSERT INTO loyalty_ledger (id, customer_id, sale_id, type, points, balance_after, reason, user_id, created_at)
               VALUES ($1,$2,$3,'redeem',$4,$5,$6,$7,$8)`,
              [`ll-red-${id}`, customerRow.id, id, -pointsRedeemed, runningPts, `استبدال نقاط فاتورة ${orderNumber}`, req.user.id, createdAt]
            );
          }
          if (loyaltyOn && pointsEarned > 0) {
            runningPts += pointsEarned;
            const mainRule = loyaltyApplied[0] || null;
            await tx.query(
              `INSERT INTO loyalty_ledger (id, customer_id, sale_id, type, points, balance_after, rule_id, rule_version, reason, user_id, created_at)
               VALUES ($1,$2,$3,'earn',$4,$5,$6,$7,$8,$9,$10)`,
              [`ll-earn-${id}`, customerRow.id, id, pointsEarned, runningPts, mainRule?.id || null, mainRule?.version || null, `كسب نقاط فاتورة ${orderNumber}`, req.user.id, createdAt]
            );
          }
          const nextOrdersCount = Number(customerRow.orders_count || 0) + 1;
          const nextTotalSpent = addMoney(parseFloat(customerRow.total_spent || 0), total);
          await tx.query(
            'UPDATE customers SET points_balance=$2, orders_count=$3, total_spent=$4, last_order_at=$5, updated_at=NOW() WHERE id=$1',
            [customerRow.id, runningPts, nextOrdersCount, nextTotalSpent, createdAt]
          );
        }

        // Financial side-effects
        if (paymentMethod === 'cash') {
          await tx.query(
            `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
             VALUES ($1,$2,'sale',$3,$4,$5,$6)`,
            [`cm-sale-${id}`, shiftId, total, id, `فاتورة ${orderNumber}`, req.user.id]
          );
          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, is_legacy)
             VALUES ($1,'income','sales',$2,$3,$4,$5,$6,'cash',$7,$8,false)`,
            [`tr-sale-${id}`, total, dateStr, `مبيعات فاتورة ${orderNumber}`, id, JSON.stringify(performedBy), shiftId, id]
          );
        } else if (paymentMethod === 'instapay') {
          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, is_legacy)
             VALUES ($1,'income','sales',$2,$3,$4,$5,$6,'instapay',$7,$8,false)`,
            [`tr-sale-${id}`, total, dateStr, `مبيعات InstaPay ${orderNumber}`, id, JSON.stringify(performedBy), shiftId, id]
          );
        } else if (paymentMethod === 'credit') {
          const newBalance = addMoney(parseFloat(customerRow.balance || 0), total);
          await tx.query('UPDATE customers SET balance=$2, updated_at=NOW() WHERE id=$1', [customerId, newBalance]);
          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
             VALUES ($1,'customer',$2,'credit_sale',$3,$4,$5,$6,$7)`,
            [`pl-sale-${id}`, customerId, total, newBalance, id, `فاتورة آجل ${orderNumber}`, req.user.id]
          );
        }

        await recalcShiftStats(tx, shiftId);

        if (offlinePriceOverrides.length > 0) {
          await writeAudit(tx, req.user, 'sale.offline_price_override', 'order', id, {
            orderNumber,
            overrides: offlinePriceOverrides,
          });
          const driftText = `فاتورة ${orderNumber} بتغيير سعر أوفلاين (${offlinePriceOverrides.map(o => `${o.shownPrice} بدلاً من ${o.serverPrice}`).join('، ')})`;
          events.push({
            kind: 'price_drift', ref: id, type: 'warning',
            titleAr: 'تنبيه فرق سعر أوفلاين', titleEn: 'Offline price difference',
            messageAr: driftText,
            messageEn: `Invoice ${orderNumber}: ${offlinePriceOverrides.map(o => `${o.shownPrice} instead of ${o.serverPrice}`).join(', ')}`,
          });
        }
        const [payAr, payEn] = payment(paymentMethod);
        const by = req.user.name || req.user.username;
        events.push({
          kind: 'sale_new', ref: id, type: 'success',
          titleAr: `فاتورة جديدة: ${money(total)}`, titleEn: `New sale: ${moneyEn(total)}`,
          messageAr: `رقم ${orderNumber} (${payAr}) بواسطة ${by}`, messageEn: `No. ${orderNumber} (${payEn}) by ${by}`,
        });
        if (paymentMethod === 'credit') {
          events.push({
            kind: 'sale_credit', ref: id, type: 'info',
            titleAr: `بيع آجل: ${money(total)}`, titleEn: `Credit sale: ${moneyEn(total)}`,
            messageAr: `${customerRow.name}، فاتورة ${orderNumber}`, messageEn: `${customerRow.name}, invoice ${orderNumber}`,
          });
        }
        if (exceedsCashierDiscountLimit(subtotal, discount)) {
          events.push({
            kind: 'sale_discount', ref: id, type: 'warning',
            titleAr: `خصم كبير: ${money(discount)}`, titleEn: `Large discount: ${moneyEn(discount)}`,
            messageAr: `فاتورة ${orderNumber} من إجمالي ${money(subtotal)} بواسطة ${by}${discountReason ? `. السبب: ${discountReason}` : ''}`,
            messageEn: `Invoice ${orderNumber}, out of ${moneyEn(subtotal)}, by ${by}${discountReason ? `. Reason: ${discountReason}` : ''}`,
          });
        }
        await writeAudit(tx, req.user, 'sale.create', 'order', id, {
          orderNumber,
          total,
          paymentMethod,
          source,
          shiftId,
        });

        const resBody = {
          id,
          orderNumber,
          items: orderItems,
          subtotal,
          discount,
          loyaltyDiscount,
          pointsRedeemed,
          pointsRedeemValue,
          pointsEarned,
          loyaltyApplied,
          loyaltyMismatch,
          tax,
          serviceCharge,
          total,
          stockWarnings,
          paymentMethod,
          amountReceived,
          changeAmount,
          customerId: customerId || null,
          customerName: customerRow?.name || null,
          type: orderType,
          source,
          status: 'completed',
          kitchenStatus: 'pending',
          callNumber,
          discountReason,
          shiftId,
          businessDate: dateStr,
          createdAt,
          performedBy,
        };
        if (req.user.role !== 'cashier' && !req.user.hideCosts) {
          resBody.costTotal = costTotal;
        }
        return resBody;
      });
    });

    await notify(req, events);
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/void', async (req, res, next) => {
  try {
    await ensureLoyaltySchema();
    const orderId = req.params.id;
    const d = req.body || {};
    const reason = requireString(d.reason, 'reason');
    const restock = Boolean(d.restock);
    const events = [];

    const result = await withTransaction(async tx => {
      const { rows: orderRows } = await tx.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      const order = orderRows[0];
      if (!order) {
        throw new HttpError(404, 'NOT_FOUND', 'الفاتورة غير موجودة');
      }

      if (order.status === 'voided' || order.status === 'cancelled') {
        return {
          status: 200,
          body: {
            ok: true,
            id: order.id,
            status: order.status,
            voidReason: order.void_reason,
            voidedAt: order.voided_at,
            alreadyVoided: true,
          },
        };
      }

      const idempKey = `void:${orderId}`;
      return withIdempotency(tx, { id: idempKey, kind: 'sales.void', payload: { orderId } }, async () => {
        const now = new Date().toISOString();
        const dateStr = businessDate(now);
        const total = parseFloat(order.total || 0);
        const pm = String(order.payment_method || 'cash').toLowerCase();

        await tx.query(
          `UPDATE orders SET status='voided', void_reason=$2, voided_at=$3, voided_by=$4, updated_at=NOW() WHERE id=$1`,
          [orderId, reason, now, req.user.id]
        );

        const origTrRes = await tx.query(
          "SELECT id FROM treasury_transactions WHERE order_id=$1 AND reversal_of IS NULL LIMIT 1",
          [orderId]
        );
        const origTrId = origTrRes.rows[0]?.id || null;

        if (pm === 'cash') {
          let targetShiftId = null;
          if (order.shift_id) {
            const s1 = await tx.query('SELECT id, status FROM shifts WHERE id=$1 FOR UPDATE', [order.shift_id]);
            if (s1.rows[0]?.status === 'open') targetShiftId = s1.rows[0].id;
          }
          if (!targetShiftId && d.shiftId) {
            const s2 = await tx.query('SELECT id, status FROM shifts WHERE id=$1 FOR UPDATE', [d.shiftId]);
            if (s2.rows[0]?.status === 'open') targetShiftId = s2.rows[0].id;
          }
          if (targetShiftId) {
            await tx.query(
              `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
               VALUES ($1,$2,'void',$3,$4,$5,$6)`,
              [`cm-void-${orderId}`, targetShiftId, -total, orderId, reason, req.user.id]
            );
          }
          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, reversal_of, is_legacy)
             VALUES ($1,'expense','sale_void',$2,$3,$4,$5,$6,'cash',$7,$8,$9,false)`,
            [
              `tr-void-${orderId}`,
              total,
              dateStr,
              `إلغاء فاتورة ${order.order_number || orderId}: ${reason}`,
              orderId,
              JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role }),
              targetShiftId,
              orderId,
              origTrId || orderId,
            ]
          );
        } else if (pm === 'instapay' || pm === 'card') {
          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, reversal_of, is_legacy)
             VALUES ($1,'expense','sale_void',$2,$3,$4,$5,$6,'instapay',$7,$8,$9,false)`,
            [
              `tr-void-${orderId}`,
              total,
              dateStr,
              `إلغاء فاتورة InstaPay ${order.order_number || orderId}: ${reason}`,
              orderId,
              JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role }),
              order.shift_id || null,
              orderId,
              origTrId || orderId,
            ]
          );
        } else if (pm === 'credit' && order.customer_id) {
          const custRes = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [order.customer_id]);
          if (custRes.rows[0]) {
            const newBal = subMoney(parseFloat(custRes.rows[0].balance || 0), total);
            await tx.query('UPDATE customers SET balance=$2, updated_at=NOW() WHERE id=$1', [order.customer_id, newBal]);
            await tx.query(
              `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
               VALUES ($1,'customer',$2,'void',$3,$4,$5,$6,$7)`,
              [`pl-void-${orderId}`, order.customer_id, -total, newBal, orderId, reason, req.user.id]
            );
          }
        }

        if (order.shift_id) {
          await recalcShiftStats(tx, order.shift_id);
        }

        // Batch L (L-Q7): Reverse loyalty points & customer counters on void inside same transaction
        if (order.customer_id) {
          const cRes = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [order.customer_id]);
          if (cRes.rows[0]) {
            const cust = cRes.rows[0];
            let runningPts = Number(cust.points_balance || 0);
            const origEarned = Number(order.points_earned || 0);
            const origRedeemed = Number(order.points_redeemed || 0);
            if (origEarned > 0) {
              runningPts -= origEarned;
              await tx.query(
                `INSERT INTO loyalty_ledger (id, customer_id, sale_id, type, points, balance_after, reason, user_id, created_at)
                 VALUES ($1,$2,$3,'void_earn',$4,$5,$6,$7,$8)`,
                [`ll-ve-${orderId}`, cust.id, orderId, -origEarned, runningPts, `عكس نقاط مكتسبة لإلغاء ${order.order_number || orderId}: ${reason}`, req.user.id, now]
              );
            }
            if (origRedeemed > 0) {
              runningPts += origRedeemed;
              await tx.query(
                `INSERT INTO loyalty_ledger (id, customer_id, sale_id, type, points, balance_after, reason, user_id, created_at)
                 VALUES ($1,$2,$3,'void_redeem',$4,$5,$6,$7,$8)`,
                [`ll-vr-${orderId}`, cust.id, orderId, origRedeemed, runningPts, `إرجاع نقاط مستبدلة لإلغاء ${order.order_number || orderId}: ${reason}`, req.user.id, now]
              );
            }
            const nextCount = Math.max(0, Number(cust.orders_count || 0) - 1);
            const nextSpent = Math.max(0, subMoney(parseFloat(cust.total_spent || 0), total));
            await tx.query(
              'UPDATE customers SET points_balance=$2, orders_count=$3, total_spent=$4, updated_at=NOW() WHERE id=$1',
              [cust.id, runningPts, nextCount, nextSpent]
            );
          }
        }

        if (restock) {
          const { rows: saleMovs } = await tx.query(
            "SELECT item_id, warehouse_id, delta, unit_cost FROM stock_movements WHERE reference_id=$1 AND type='sale' ORDER BY item_id ASC",
            [orderId]
          );
          if (saleMovs.length > 0) {
            const invMap = await lockInventoryItems(tx, saleMovs.map(m => m.item_id));
            for (const m of saleMovs) {
              const invRow = invMap.get(m.item_id);
              if (!invRow) continue;
              const revDelta = roundQty4(-parseFloat(m.delta ?? m.quantity ?? 0));
              if (revDelta === 0) continue;
              await applyStockDelta(tx, {
                itemRow: invRow,
                itemId: m.item_id,
                warehouseId: m.warehouse_id,
                delta: revDelta,
                type: 'void',
                unitCost: parseFloat(m.unit_cost || 0),
                referenceId: orderId,
                userId: req.user.id,
                notes: `إرجاع إلغاء: ${reason}`,
                dateStr,
              });
            }
          }
        }

        const by = req.user.name || req.user.username;
        const number = order.order_number || orderId;
        events.push({
          kind: 'sale_void', ref: orderId, type: 'error',
          titleAr: `إلغاء فاتورة: ${money(total)}`, titleEn: `Sale voided: ${moneyEn(total)}`,
          messageAr: `فاتورة ${number} بواسطة ${by}. السبب: ${reason}`, messageEn: `Invoice ${number} by ${by}. Reason: ${reason}`,
        });

        await writeAudit(tx, req.user, 'sale.void', 'order', orderId, { reason, restock, total, paymentMethod: pm }, { reason });

        return {
          ok: true,
          id: orderId,
          status: 'voided',
          voidReason: reason,
          voidedAt: now,
          restock,
        };
      });
    });

    await notify(req, events);
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/payment-method', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const orderId = req.params.id;
    const d = req.body || {};
    const newMethod = requireEnum(d.paymentMethod, 'paymentMethod', ['cash', 'instapay', 'credit']);
    const newCustomerId = newMethod === 'credit'
      ? requireString(d.customerId, 'customerId')
      : optionalString(d.customerId, 'customerId', { max: 100 });
    const events = [];

    const updated = await withTransaction(async tx => {
      const { rows: orderRows } = await tx.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      const order = orderRows[0];
      if (!order) throw new HttpError(404, 'NOT_FOUND', 'الفاتورة غير موجودة');
      if (order.status === 'voided' || order.status === 'cancelled') {
        throw new HttpError(409, 'ORDER_VOIDED', 'لا يمكن تغيير طريقة دفع فاتورة ملغاة');
      }

      const oldMethod = String(order.payment_method || 'cash').toLowerCase();
      if (oldMethod === newMethod && (newMethod !== 'credit' || order.customer_id === newCustomerId)) {
        return { id: order.id, paymentMethod: newMethod, customerId: order.customer_id };
      }

      const total = parseFloat(order.total || 0);
      const dateStr = businessDate(new Date());
      const uid = crypto.randomUUID().slice(0, 8);
      const perf = JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role });

      // Reverse old
      if (oldMethod === 'cash') {
        if (order.shift_id) {
          await tx.query(
            `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
             VALUES ($1,$2,'payment_change',$3,$4,'تغيير طريقة الدفع',$5)`,
            [`cm-pm-rev-${orderId}-${uid}`, order.shift_id, -total, orderId, req.user.id]
          );
        }
        await tx.query(
          `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, reversal_of, is_legacy)
           VALUES ($1,'expense','payment_change',$2,$3,$4,$5,$6,'cash',$7,$8,$9,false)`,
          [`tr-pm-rev-${orderId}-${uid}`, total, dateStr, `عكس كاش لتغيير الدفع ${order.order_number || orderId}`, orderId, perf, order.shift_id || null, orderId, orderId]
        );
      } else if (oldMethod === 'instapay' || oldMethod === 'card') {
        await tx.query(
          `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, reversal_of, is_legacy)
           VALUES ($1,'expense','payment_change',$2,$3,$4,$5,$6,'instapay',$7,$8,$9,false)`,
          [`tr-pm-rev-${orderId}-${uid}`, total, dateStr, `عكس InstaPay لتغيير الدفع ${order.order_number || orderId}`, orderId, perf, order.shift_id || null, orderId, orderId]
        );
      } else if (oldMethod === 'credit' && order.customer_id) {
        const cOld = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [order.customer_id]);
        if (cOld.rows[0]) {
          const bal = subMoney(parseFloat(cOld.rows[0].balance || 0), total);
          await tx.query('UPDATE customers SET balance=$2, updated_at=NOW() WHERE id=$1', [order.customer_id, bal]);
          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
             VALUES ($1,'customer',$2,'payment_change',$3,$4,$5,'تغيير طريقة الدفع',$6)`,
            [`pl-pm-rev-${orderId}-${uid}`, order.customer_id, -total, bal, orderId, req.user.id]
          );
        }
      }

      // Apply new
      let finalCustomerName = null;
      if (newMethod === 'cash') {
        if (order.shift_id) {
          await tx.query(
            `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
             VALUES ($1,$2,'payment_change',$3,$4,'تغيير طريقة الدفع إلى كاش',$5)`,
            [`cm-pm-new-${orderId}-${uid}`, order.shift_id, total, orderId, req.user.id]
          );
        }
        await tx.query(
          `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, is_legacy)
           VALUES ($1,'income','sales',$2,$3,$4,$5,$6,'cash',$7,$8,false)`,
          [`tr-pm-new-${orderId}-${uid}`, total, dateStr, `تحصيل كاش لتغيير الدفع ${order.order_number || orderId}`, orderId, perf, order.shift_id || null, orderId]
        );
      } else if (newMethod === 'instapay') {
        await tx.query(
          `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, order_id, is_legacy)
           VALUES ($1,'income','sales',$2,$3,$4,$5,$6,'instapay',$7,$8,false)`,
          [`tr-pm-new-${orderId}-${uid}`, total, dateStr, `تحصيل InstaPay لتغيير الدفع ${order.order_number || orderId}`, orderId, perf, order.shift_id || null, orderId]
        );
      } else if (newMethod === 'credit') {
        const cNew = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [newCustomerId]);
        if (!cNew.rows[0]) throw new HttpError(422, 'VALIDATION', 'العميل غير موجود', { customerId: 'غير موجود' });
        finalCustomerName = cNew.rows[0].name;
        const bal = addMoney(parseFloat(cNew.rows[0].balance || 0), total);
        await tx.query('UPDATE customers SET balance=$2, updated_at=NOW() WHERE id=$1', [newCustomerId, bal]);
        await tx.query(
          `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
           VALUES ($1,'customer',$2,'payment_change',$3,$4,$5,'تحويل إلى آجل',$6)`,
          [`pl-pm-new-${orderId}-${uid}`, newCustomerId, total, bal, orderId, req.user.id]
        );
      }

      await tx.query(
        'UPDATE orders SET payment_method=$2, customer_id=$3, customer_name=$4, updated_at=NOW() WHERE id=$1',
        [orderId, newMethod, newMethod === 'credit' ? newCustomerId : null, finalCustomerName]
      );
      if (order.shift_id) await recalcShiftStats(tx, order.shift_id);

      await writeAudit(tx, req.user, 'sale.payment_method', 'order', orderId, {
        from: oldMethod,
        to: newMethod,
        customerId: newMethod === 'credit' ? newCustomerId : null,
      });

      const number = order.order_number || orderId;
      events.push({
        kind: 'sale_payment', ref: `${orderId}-${uid}`, type: 'info',
        titleAr: 'تغيير طريقة الدفع', titleEn: 'Payment method changed',
        messageAr: `فاتورة ${number} (${money(total)}): من ${payment(oldMethod)[0]} إلى ${payment(newMethod)[0]}`,
        messageEn: `Invoice ${number} (${moneyEn(total)}): ${payment(oldMethod)[1]} to ${payment(newMethod)[1]}`,
      });

      return { id: orderId, paymentMethod: newMethod, customerId: newMethod === 'credit' ? newCustomerId : null };
    });
    await notify(req, events);

    res.json({ ok: true, ...updated });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
