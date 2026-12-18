const router = require('express').Router();
const { query } = require('../db');
const { HttpError } = require('../lib/authCore');
const { requirePositiveNumber } = require('../lib/validate');
const { roundMoney } = require('../lib/money');
const { ensureD3Schema } = require('../lib/d3Schema');

const toClient = r => ({
  id: r.id,
  type: r.type,
  category: r.category,
  amount: parseFloat(r.amount || 0),
  date: r.date,
  description: r.description,
  referenceId: r.reference_id,
  performedBy: r.performed_by,
  account: r.account || 'cash',
  shiftId: r.shift_id || null,
  orderId: r.order_id || null,
  reversalOf: r.reversal_of || null,
  isLegacy: Boolean(r.is_legacy),
  createdAt: r.created_at,
});

router.get('/', async (_req, res, next) => {
  try {
    await ensureD3Schema();
    const { rows } = await query('SELECT * FROM treasury_transactions ORDER BY date DESC, created_at DESC');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.get('/summary', async (_req, res, next) => {
  try {
    await ensureD3Schema();
    const { rows } = await query(
      `SELECT account, type, COALESCE(SUM(amount), 0) AS total
       FROM treasury_transactions
       WHERE COALESCE(is_legacy, false) = false
       GROUP BY account, type`
    );
    let cashBalance = 0;
    let instapayBalance = 0;
    for (const r of rows) {
      const amt = parseFloat(r.total || 0);
      const signed = r.type === 'expense' ? -amt : amt;
      if (r.account === 'instapay') instapayBalance += signed;
      else cashBalance += signed;
    }
    res.json({
      cashBalance: roundMoney(cashBalance),
      instapayBalance: roundMoney(instapayBalance),
    });
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const { id, type, category, amount, date, description, referenceId, account } = req.body;
    const validAmount = roundMoney(requirePositiveNumber(amount, 'amount'));
    const perf = JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role });
    await query(
      `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, is_legacy)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false) ON CONFLICT (id) DO NOTHING`,
      [id, type, category, validAmount, String(date || new Date().toISOString()).slice(0, 10), description, referenceId || null, perf, account || 'cash']
    );
    res.json({ ...req.body, amount: validAmount });
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const existing = await query('SELECT id, order_id, shift_id, reference_id, reversal_of FROM treasury_transactions WHERE id=$1', [req.params.id]);
    const row = existing.rows[0];
    if (row && (row.order_id || row.shift_id || row.reference_id || row.reversal_of)) {
      throw new HttpError(409, 'LINKED_RECORD', 'لا يمكن تعديل قيد خزينة مرتبط بعملية أخرى');
    }
    const { type, category, amount, date, description, referenceId, account } = req.body;
    const validAmount = roundMoney(requirePositiveNumber(amount, 'amount'));
    const perf = JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role });
    await query(
      `UPDATE treasury_transactions SET type=$2, category=$3, amount=$4, date=$5, description=$6, reference_id=$7, performed_by=$8, account=$9, updated_at=NOW() WHERE id=$1`,
      [req.params.id, type, category, validAmount, String(date || new Date().toISOString()).slice(0, 10), description, referenceId || null, perf, account || 'cash']
    );
    res.json({ ...req.body, amount: validAmount, id: req.params.id });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const existing = await query('SELECT id, order_id, shift_id, reference_id, reversal_of FROM treasury_transactions WHERE id=$1', [req.params.id]);
    const row = existing.rows[0];
    if (row && (row.order_id || row.shift_id || row.reference_id || row.reversal_of)) {
      throw new HttpError(409, 'LINKED_RECORD', 'لا يمكن حذف قيد خزينة مرتبط بعملية أخرى');
    }
    await query('DELETE FROM treasury_transactions WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
