const router = require('express').Router();
const { query } = require('../db');
const { ensureD3Schema } = require('../lib/d3Schema');

const ensureOrdersSchema = () => ensureD3Schema();

const toClient = (r, isCashier = false) => {
  const out = {
    id: r.id,
    orderNumber: r.order_number || r.id,
    items: typeof r.items === 'string' ? JSON.parse(r.items || '[]') : (r.items || []),
    subtotal: parseFloat(r.subtotal || 0),
    discount: parseFloat(r.discount || 0),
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
    const isCashier = req.user?.role === 'cashier';
    if (isCashier) {
      const sh = await query("SELECT id FROM shifts WHERE user_id=$1 AND status='open' LIMIT 1", [req.user.id]);
      const openShiftId = sh.rows[0]?.id;
      if (!openShiftId) return res.json([]);
      const { rows } = await query('SELECT * FROM orders WHERE shift_id=$1 ORDER BY created_at DESC', [openShiftId]);
      return res.json(rows.map(r => toClient(r, true)));
    }
    const { rows } = await query('SELECT * FROM orders ORDER BY created_at DESC');
    res.json(rows.map(r => toClient(r, false)));
  } catch (e) { next(e); }
});

router.ensureOrdersSchema = ensureOrdersSchema;
module.exports = router;
