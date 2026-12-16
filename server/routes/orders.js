const router = require('express').Router();
const { query } = require('../db');
const { ensureD3Schema } = require('../lib/d3Schema');

const ensureOrdersSchema = () => ensureD3Schema();

const toClient = r => ({
  id: r.id,
  orderNumber: r.order_number || r.id,
  items: typeof r.items === 'string' ? JSON.parse(r.items || '[]') : (r.items || []),
  subtotal: parseFloat(r.subtotal || 0),
  discount: parseFloat(r.discount || 0),
  tax: parseFloat(r.tax || 0),
  serviceCharge: parseFloat(r.service_charge || 0),
  total: parseFloat(r.total || 0),
  costTotal: parseFloat(r.cost_total || 0),
  paymentMethod: r.payment_method,
  amountReceived: r.amount_received ? parseFloat(r.amount_received) : undefined,
  changeAmount: r.change_amount ? parseFloat(r.change_amount) : undefined,
  customerId: r.customer_id,
  customerName: r.customer_name,
  type: r.type,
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
});

router.get('/', async (_req, res, next) => {
  try {
    await ensureD3Schema();
    const { rows } = await query('SELECT * FROM orders ORDER BY created_at DESC');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.ensureOrdersSchema = ensureOrdersSchema;
module.exports = router;
