const router = require('express').Router();
const { query } = require('../db');
const { ensureColumns } = require('../columns');

let ordersSchemaReady = false;
async function ensureOrdersSchema() {
  await ensureColumns('orders', {
    table_id: 'VARCHAR(100)',
    table_name: 'VARCHAR(100)',
    order_number: 'VARCHAR(100)',
  });
  if (!ordersSchemaReady) {
    await query(`UPDATE orders SET order_number = id WHERE order_number IS NULL OR order_number = ''`);
    await query(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_order_number ON orders(order_number) WHERE order_number IS NOT NULL`
    );
    ordersSchemaReady = true;
  }
}

router.use((_req, _res, next) => {
  ensureOrdersSchema().then(() => next(), next);
});

const toClient = r => ({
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
  type: r.type,
  status: r.status,
  tableId: r.table_id || undefined,
  tableName: r.table_name || undefined,
  createdAt: r.created_at,
  completedAt: r.completed_at,
  shiftId: r.shift_id,
  performedBy: typeof r.performed_by === 'string' ? JSON.parse(r.performed_by || 'null') : r.performed_by,
});

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) sorted[key] = canonicalize(v);
    }
    return sorted;
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function sameOrderPayload(existingRow, d) {
  const ex = toClient(existingRow);
  const incomingOrderNumber = d.orderNumber || d.id;
  return (
    ex.orderNumber === incomingOrderNumber &&
    Math.round(ex.total * 100) === Math.round(Number(d.total || 0) * 100) &&
    Math.round(ex.subtotal * 100) === Math.round(Number(d.subtotal || 0) * 100) &&
    Math.round(ex.discount * 100) === Math.round(Number(d.discount || 0) * 100) &&
    (ex.paymentMethod || '') === (d.paymentMethod || '') &&
    (ex.type || '') === (d.type || '') &&
    (ex.customerId || null) === (d.customerId || null) &&
    (ex.tableId || null) === (d.tableId || null) &&
    canonicalJson(ex.items || []) === canonicalJson(d.items || [])
  );
}

function isUniqueConstraintError(err) {
  const msg = String(err?.message || '');
  return (
    err?.code === '23505' ||
    err?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    err?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    err?.errcode === 1555 ||
    err?.errcode === 2067 ||
    msg.includes('UNIQUE constraint failed') ||
    msg.includes('duplicate key value')
  );
}

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM orders ORDER BY created_at DESC');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const d = req.body;
    if (Number(d.total) < 0 || Number(d.subtotal) < 0) {
      return res.status(422).json({ ok: false, code: 'VALIDATION', error: 'المبلغ لا يمكن أن يكون سالبًا' });
    }
    const orderNumber = d.orderNumber || d.id;

    // Check existing by id first (idempotent retry vs conflict)
    const existingById = await query('SELECT * FROM orders WHERE id = $1', [d.id]);
    if (existingById.rows.length > 0) {
      if (sameOrderPayload(existingById.rows[0], d)) {
        return res.json(toClient(existingById.rows[0]));
      }
      return res.status(409).json({
        ok: false,
        code: 'ORDER_CONFLICT',
        error: 'Order ID already exists with different content',
      });
    }

    try {
      await query(
        `INSERT INTO orders (id, order_number, items, subtotal, discount, tax, service_charge, total, payment_method, amount_received, change_amount, customer_id, customer_name, type, status, created_at, completed_at, shift_id, performed_by, table_id, table_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [
          d.id,
          orderNumber,
          JSON.stringify(d.items || []),
          d.subtotal,
          d.discount,
          d.tax,
          d.serviceCharge,
          d.total,
          d.paymentMethod,
          d.amountReceived || null,
          d.changeAmount || null,
          d.customerId || null,
          d.customerName || null,
          d.type,
          d.status,
          d.createdAt || new Date().toISOString(),
          d.completedAt || null,
          d.shiftId || null,
          JSON.stringify(d.performedBy || null),
          d.tableId || null,
          d.tableName || null,
        ]
      );
    } catch (insertErr) {
      if (!isUniqueConstraintError(insertErr)) throw insertErr;
      const recheck = await query('SELECT * FROM orders WHERE id = $1', [d.id]);
      if (recheck.rows.length > 0 && sameOrderPayload(recheck.rows[0], d)) {
        return res.json(toClient(recheck.rows[0]));
      }
      return res.status(409).json({
        ok: false,
        code: 'ORDER_NUMBER_CONFLICT',
        error: 'Order ID or order number already exists',
      });
    }

    res.json({ ...d, orderNumber });
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const d = req.body;
    const fields = [];
    const vals = [req.params.id];
    let i = 2;
    if (d.status !== undefined) { fields.push(`status=$${i++}`); vals.push(d.status); }
    if (d.completedAt !== undefined) { fields.push(`completed_at=$${i++}`); vals.push(d.completedAt); }
    if (d.items !== undefined) { fields.push(`items=$${i++}`); vals.push(JSON.stringify(d.items)); }
    if (d.paymentMethod !== undefined) { fields.push(`payment_method=$${i++}`); vals.push(d.paymentMethod); }
    if (d.customerId !== undefined) { fields.push(`customer_id=$${i++}`); vals.push(d.customerId); }
    if (d.customerName !== undefined) { fields.push(`customer_name=$${i++}`); vals.push(d.customerName); }
    if (d.total !== undefined) { fields.push(`total=$${i++}`); vals.push(d.total); }
    if (d.discount !== undefined) { fields.push(`discount=$${i++}`); vals.push(d.discount); }
    if (fields.length === 0) return res.json({ ok: true });
    fields.push('updated_at=NOW()');
    await query(`UPDATE orders SET ${fields.join(',')} WHERE id=$1`, vals);
    res.json({ ...d, id: req.params.id });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM orders WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.ensureOrdersSchema = ensureOrdersSchema;
module.exports = router;
