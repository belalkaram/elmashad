const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { addMoney, subMoney, roundMoney } = require('../lib/money');
const { requireString, optionalString, requirePositiveNumber, requireEnum } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD3Schema } = require('../lib/d3Schema');

const toClient = r => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  address: r.address,
  balance: parseFloat(r.balance || 0),
});

router.get('/', async (_req, res, next) => {
  try {
    await ensureD3Schema();
    const { rows } = await query('SELECT * FROM customers ORDER BY name');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const d = req.body || {};
    const id = requireString(d.id || `cust-${crypto.randomUUID()}`, 'id');
    const name = requireString(d.name, 'name');
    const phone = optionalString(d.phone, 'phone', { max: 50 });
    const address = optionalString(d.address, 'address', { max: 255 });
    const rawBal = Number(d.balance ?? 0);
    if (!Number.isFinite(rawBal) || rawBal < 0) {
      throw new HttpError(422, 'VALIDATION', 'الرصيد الافتتاحي غير صالح', { balance: 'غير صالح' });
    }
    const initialBalance = roundMoney(rawBal);
    if (initialBalance !== 0 && req.user.role === 'cashier') {
      throw new HttpError(403, 'FORBIDDEN', 'إضافة رصيد افتتاحي غير مسموح للكاشير');
    }

    const saved = await withTransaction(async tx => {
      const existing = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [id]);
      if (existing.rows.length > 0) {
        await tx.query(
          'UPDATE customers SET name=$2, phone=$3, address=$4, updated_at=NOW() WHERE id=$1',
          [id, name, phone, address]
        );
      } else {
        await tx.query(
          'INSERT INTO customers (id, name, phone, address, balance) VALUES ($1,$2,$3,$4,$5)',
          [id, name, phone, address, initialBalance]
        );
        if (initialBalance !== 0) {
          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, note, user_id)
             VALUES ($1,'customer',$2,'opening',$3,$4,'رصيد افتتاحي',$5)`,
            [`pl-open-${id}`, id, initialBalance, initialBalance, req.user.id]
          );
        }
      }
      const { rows } = await tx.query('SELECT * FROM customers WHERE id=$1', [id]);
      return toClient(rows[0]);
    });

    res.json(saved);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const d = req.body || {};
    const name = requireString(d.name, 'name');
    const phone = optionalString(d.phone, 'phone', { max: 50 });
    const address = optionalString(d.address, 'address', { max: 255 });

    const { rows } = await query(
      'UPDATE customers SET name=$2, phone=$3, address=$4, updated_at=NOW() WHERE id=$1 RETURNING *',
      [req.params.id, name, phone, address]
    );
    if (!rows.length) throw new HttpError(404, 'NOT_FOUND', 'العميل غير موجود');
    res.json(toClient(rows[0]));
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const existing = await query('SELECT balance FROM customers WHERE id=$1', [req.params.id]);
    if (existing.rows.length && Math.round(Number(existing.rows[0].balance || 0) * 100) !== 0) {
      throw new HttpError(409, 'HAS_BALANCE', 'لا يمكن حذف عميل عليه رصيد');
    }
    await query('DELETE FROM customers WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.post('/:id/collect', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const customerId = req.params.id;
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const amount = roundMoney(requirePositiveNumber(d.amount, 'amount'));
    const paymentMethod = requireEnum(d.paymentMethod || 'cash', 'paymentMethod', ['cash', 'instapay']);
    const note = optionalString(d.note, 'note', { max: 300 }) || 'تحصيل من عميل';
    const shiftId = optionalString(d.shiftId, 'shiftId', { max: 100 });

    const result = await withTransaction(async tx => {
      return withIdempotency(
        tx,
        { id: `collect:${id}`, kind: 'customers.collect', payload: { id, customerId, amount, paymentMethod, shiftId, note } },
        async () => {
          const { rows: custRows } = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [customerId]);
          const cust = custRows[0];
          if (!cust) throw new HttpError(404, 'NOT_FOUND', 'العميل غير موجود');

          const currentBalance = roundMoney(parseFloat(cust.balance || 0));
          if (amount > currentBalance) {
            throw new HttpError(422, 'VALIDATION', 'مبلغ التحصيل أكبر من رصيد العميل المستحق', { amount: 'أكبر من الرصيد' });
          }

          const newBalance = subMoney(currentBalance, amount);
          await tx.query('UPDATE customers SET balance=$2, updated_at=NOW() WHERE id=$1', [customerId, newBalance]);

          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
             VALUES ($1,'customer',$2,'collection',$3,$4,$5,$6,$7)`,
            [`pl-col-${id}`, customerId, -amount, newBalance, id, note, req.user.id]
          );

          const dateStr = new Date().toISOString().slice(0, 10);
          const perf = JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role });

          let activeShiftId = shiftId;
          if (paymentMethod === 'cash') {
            if (activeShiftId) {
              const sRes = await tx.query('SELECT id, status FROM shifts WHERE id=$1 FOR UPDATE', [activeShiftId]);
              if (!sRes.rows[0] || sRes.rows[0].status !== 'open') {
                throw new HttpError(422, 'SHIFT_NOT_OPEN', 'الوردية المحددة غير مفتوحة', { shiftId: 'ليست مفتوحة' });
              }
            } else {
              const openShift = await tx.query("SELECT id FROM shifts WHERE user_id=$1 AND status='open' LIMIT 1", [req.user.id]);
              activeShiftId = openShift.rows[0]?.id || null;
            }
            if (activeShiftId) {
              await tx.query(
                `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
                 VALUES ($1,$2,'collection',$3,$4,$5,$6)`,
                [`cm-col-${id}`, activeShiftId, amount, id, `${cust.name}: ${note}`, req.user.id]
              );
            }
          }

          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, is_legacy)
             VALUES ($1,'income','customer_collection',$2,$3,$4,$5,$6,$7,$8,false)`,
            [`tr-col-${id}`, amount, dateStr, `تحصيل من ${cust.name}: ${note}`, id, perf, paymentMethod, activeShiftId || null]
          );

          await writeAudit(tx, req.user, 'customer.collect', 'customer', customerId, {
            amount,
            paymentMethod,
            beforeBalance: currentBalance,
            afterBalance: newBalance,
          });

          return {
            ok: true,
            id,
            customerId,
            amount,
            paymentMethod,
            balance: newBalance,
          };
        }
      );
    });

    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

router.get('/:id/statement', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const { rows: custRows } = await query('SELECT * FROM customers WHERE id=$1', [req.params.id]);
    if (!custRows[0]) throw new HttpError(404, 'NOT_FOUND', 'العميل غير موجود');

    const { rows: entries } = await query(
      `SELECT * FROM party_ledger
       WHERE party_type='customer' AND party_id=$1
       ORDER BY created_at ASC, id ASC`,
      [req.params.id]
    );

    res.json({
      customer: toClient(custRows[0]),
      entries: entries.map(e => ({
        id: e.id,
        kind: e.kind,
        amount: parseFloat(e.amount || 0),
        balanceAfter: parseFloat(e.balance_after || 0),
        referenceId: e.reference_id,
        note: e.note,
        userId: e.user_id,
        createdAt: e.created_at,
      })),
    });
  } catch (e) { next(e); }
});

module.exports = router;
