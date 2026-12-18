const router = require('express').Router();
const { query } = require('../db');
const { ensureD3Schema } = require('../lib/d3Schema');
const { HttpError } = require('../lib/authCore');
const { requireEnum } = require('../lib/validate');

const ensureOrdersSchema = () => ensureD3Schema();

const toClient = (r, isCashier = false) => {
  const out = {
    id: r.id,
    orderNumber: r.order_number || r.id,
    items: typeof r.items === 'string' ? JSON.parse(r.items || '[]') : (r.items || []),
    subtotal: parseFloat(r.subtotal || 0),
    discount: parseFloat(r.discount || 0),
    loyaltyDiscount: parseFloat(r.loyalty_discount || 0),
    pointsRedeemed: Number(r.points_redeemed || 0),
    pointsRedeemValue: parseFloat(r.points_redeem_value || 0),
    pointsEarned: Number(r.points_earned || 0),
    loyaltyApplied: typeof r.loyalty_applied === 'string' ? JSON.parse(r.loyalty_applied || '[]') : (r.loyalty_applied || []),
    loyaltyMismatch: Boolean(r.loyalty_mismatch),
    tax: parseFloat(r.tax || 0),
    serviceCharge: parseFloat(r.service_charge || 0),
    total: parseFloat(r.total || 0),
    paymentMethod: r.payment_method,
    amountReceived: r.amount_received ? parseFloat(r.amount_received) : undefined,
    changeAmount: r.change_amount ? parseFloat(r.change_amount) : undefined,
    customerId: r.customer_id,
    customerName: r.customer_name,
    type: r.type === 'dine_in' ? 'dine-in' : r.type,
    source: r.source || 'pos',
    status: r.status,
    kitchenStatus: r.kitchen_status || 'pending',
    callNumber: r.call_number !== null && r.call_number !== undefined ? Number(r.call_number) : undefined,
    discountReason: r.discount_reason || undefined,
    voidReason: r.void_reason || undefined,
    voidedAt: r.voided_at || undefined,
    voidedBy: r.voided_by || undefined,
    businessDate: r.business_date || undefined,
    tableId: r.table_id || undefined,
    tableName: r.table_name || undefined,
    createdAt: r.created_at,
    completedAt: r.completed_at,
    shiftId: r.shift_id,
    performedBy: typeof r.performed_by === 'string' ? JSON.parse(r.performed_by || 'null') : r.performed_by,
  };
  if (!isCashier) {
    out.costTotal = parseFloat(r.cost_total || 0);
  }
  return out;
};

router.get('/', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const isCashier = req.user?.role === 'cashier' || Boolean(req.user?.ownShiftOnly);
    const hideCosts = req.user?.role === 'cashier' || Boolean(req.user?.hideCosts);
    const days = req.query.days ? Math.max(1, Math.min(3650, Number(req.query.days) || 0)) : 0;
    const limit = req.query.limit ? Math.max(1, Math.min(5000, Number(req.query.limit) || 0)) : 0;
    const offset = req.query.offset ? Math.max(0, Number(req.query.offset) || 0) : 0;

    const where = [];
    const params = [];
    if (isCashier) {
      const sh = await query("SELECT id FROM shifts WHERE user_id=$1 AND status='open' LIMIT 1", [req.user.id]);
      const openShiftId = sh.rows[0]?.id;
      if (!openShiftId) return res.json([]);
      params.push(openShiftId);
      where.push(`shift_id=$${params.length}`);
    }
    if (days > 0) {
      const cutoff = new Date(Date.now() - days * 86400_000).toISOString();
      params.push(cutoff);
      where.push(`created_at >= $${params.length}`);
    }

    let sql = 'SELECT * FROM orders';
    if (where.length > 0) sql += ' WHERE ' + where.join(' AND ');
    sql += ' ORDER BY created_at DESC';
    if (limit > 0) {
      params.push(limit);
      sql += ` LIMIT $${params.length}`;
      if (offset > 0) {
        params.push(offset);
        sql += ` OFFSET $${params.length}`;
      }
    }

    const { rows } = await query(sql, params);
    res.json(rows.map(r => toClient(r, hideCosts)));
  } catch (e) { next(e); }
});

router.put('/:id/kitchen-status', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const kitchenStatus = requireEnum(req.body?.kitchenStatus, 'kitchenStatus', ['pending', 'preparing', 'ready', 'served']);
    const { rows } = await query('SELECT * FROM orders WHERE id=$1', [req.params.id]);
    if (!rows[0]) {
      throw new HttpError(404, 'NOT_FOUND', 'الفاتورة غير موجودة');
    }
    await query('UPDATE orders SET kitchen_status=$2, updated_at=NOW() WHERE id=$1', [req.params.id, kitchenStatus]);
    const { rows: updated } = await query('SELECT * FROM orders WHERE id=$1', [req.params.id]);
    res.json(toClient(updated[0], req.user?.role === 'cashier' || Boolean(req.user?.hideCosts)));
  } catch (e) { next(e); }
});

router.ensureOrdersSchema = ensureOrdersSchema;
module.exports = router;
