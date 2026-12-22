const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { subMoney, roundMoney } = require('../lib/money');
const { requireString, optionalString, requirePositiveNumber, requireEnum } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD4Schema } = require('../lib/d4Schema');
const { notify, money, moneyEn } = require('../lib/notify');

const toClient = r => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  address: r.address,
  companyName: r.company_name,
  balance: parseFloat(r.balance || 0),
});

router.get('/', async (_req, res, next) => {
  try {
    await ensureD4Schema();
    const { rows } = await query('SELECT * FROM suppliers ORDER BY name');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const d = req.body || {};
    const id = requireString(d.id || `sup-${crypto.randomUUID()}`, 'id');
    const name = requireString(d.name, 'name');
    const phone = optionalString(d.phone, 'phone', { max: 50 });
    const address = optionalString(d.address, 'address', { max: 255 });
    const companyName = optionalString(d.companyName, 'companyName', { max: 255 });
    const initialBalance = roundMoney(Number(d.balance || 0));

    const saved = await withTransaction(async tx => {
      const existing = await tx.query('SELECT * FROM suppliers WHERE id=$1 FOR UPDATE', [id]);
      if (existing.rows.length > 0) {
        await tx.query(
          'UPDATE suppliers SET name=$2, phone=$3, address=$4, company_name=$5, updated_at=NOW() WHERE id=$1',
          [id, name, phone || null, address || null, companyName || null]
        );
      } else {
        await tx.query(
          'INSERT INTO suppliers (id, name, phone, address, company_name, balance) VALUES ($1,$2,$3,$4,$5,$6)',
          [id, name, phone || null, address || null, companyName || null, initialBalance]
        );
        if (initialBalance !== 0) {
          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, note, user_id)
             VALUES ($1,'supplier',$2,'opening',$3,$4,'رصيد افتتاحي',$5)`,
            [`pl-open-sup-${id}`, id, initialBalance, initialBalance, req.user.id]
          );
        }
      }
      const { rows } = await tx.query('SELECT * FROM suppliers WHERE id=$1', [id]);
      return toClient(rows[0]);
    });

    res.json(saved);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const d = req.body || {};
    const name = requireString(d.name, 'name');
    const phone = optionalString(d.phone, 'phone', { max: 50 });
    const address = optionalString(d.address, 'address', { max: 255 });
    const companyName = optionalString(d.companyName, 'companyName', { max: 255 });

    const { rows } = await query(
      'UPDATE suppliers SET name=$2, phone=$3, address=$4, company_name=$5, updated_at=NOW() WHERE id=$1 RETURNING *',
      [req.params.id, name, phone || null, address || null, companyName || null]
    );
    if (!rows.length) throw new HttpError(404, 'NOT_FOUND', 'المورد غير موجود');
    res.json(toClient(rows[0]));
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const existing = await query('SELECT balance FROM suppliers WHERE id=$1', [req.params.id]);
    if (existing.rows.length && Math.round(Number(existing.rows[0].balance || 0) * 100) !== 0) {
      throw new HttpError(409, 'HAS_BALANCE', 'لا يمكن حذف مورد له رصيد');
    }
    await query('DELETE FROM suppliers WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.post('/:id/pay', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const supplierId = req.params.id;
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const amount = roundMoney(requirePositiveNumber(d.amount, 'amount'));
    const paymentMethod = requireEnum(d.paymentMethod || 'cash', 'paymentMethod', ['cash', 'instapay']);
    const note = optionalString(d.note, 'note', { max: 300 }) || 'سداد لمورد';
    const shiftId = optionalString(d.shiftId, 'shiftId', { max: 100 });

    let supplierName = '';
    const result = await withTransaction(async tx => {
      return withIdempotency(
        tx,
        { id: `sup-pay:${id}`, kind: 'suppliers.pay', payload: { id, supplierId, amount, paymentMethod, shiftId, note } },
        async () => {
          const { rows: supRows } = await tx.query('SELECT * FROM suppliers WHERE id=$1 FOR UPDATE', [supplierId]);
          const sup = supRows[0];
          if (!sup) throw new HttpError(404, 'NOT_FOUND', 'المورد غير موجود');

          const currentBalance = roundMoney(parseFloat(sup.balance || 0));
          if (amount > currentBalance) {
            throw new HttpError(422, 'VALIDATION', 'مبلغ السداد أكبر من رصيد المورد المستحق', { amount: 'أكبر من الرصيد' });
          }

          const newBalance = subMoney(currentBalance, amount);
          await tx.query('UPDATE suppliers SET balance=$2, updated_at=NOW() WHERE id=$1', [supplierId, newBalance]);
          await tx.query(
            `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, reference_id, note, user_id)
             VALUES ($1,'supplier',$2,'payment',$3,$4,$5,$6,$7)`,
            [`pl-sup-pay-${id}`, supplierId, -amount, newBalance, id, note, req.user.id]
          );

          const dateStr = new Date().toISOString().slice(0, 10);
          const perf = JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role });
          let activeShiftId = shiftId || null;

          if (paymentMethod === 'cash' && activeShiftId) {
            const sRes = await tx.query('SELECT id, status FROM shifts WHERE id=$1 FOR UPDATE', [activeShiftId]);
            if (sRes.rows[0]?.status === 'open') {
              await tx.query(
                `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
                 VALUES ($1,$2,'supplier_payment',$3,$4,$5,$6)`,
                [`cm-sup-pay-${id}`, activeShiftId, -amount, id, `${sup.name}: ${note}`, req.user.id]
              );
            } else {
              activeShiftId = null;
            }
          }

          await tx.query(
            `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, is_legacy)
             VALUES ($1,'expense','supplier_payment',$2,$3,$4,$5,$6,$7,$8,false)`,
            [`tr-sup-pay-${id}`, amount, dateStr, `سداد للمورد ${sup.name}: ${note}`, id, perf, paymentMethod, activeShiftId]
          );

          supplierName = sup.name;
          await writeAudit(tx, req.user, 'supplier.pay', 'supplier', supplierId, {
            amount,
            paymentMethod,
            beforeBalance: currentBalance,
            afterBalance: newBalance,
          });

          return { ok: true, id, supplierId, amount, paymentMethod, balance: newBalance };
        }
      );
    });

    // supplierName stays empty when this is a repeat of a request that was already processed.
    await notify(req, supplierName ? [{
      kind: 'supplier_pay', ref: id, type: 'info',
      titleAr: `سداد لمورد: ${money(amount)}`, titleEn: `Supplier payment: ${moneyEn(amount)}`,
      messageAr: `إلى ${supplierName}، الباقي له ${money(result.body.balance)}`,
      messageEn: `To ${supplierName}, ${moneyEn(result.body.balance)} still owed`,
    }] : []);
    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

router.get('/:id/statement', async (req, res, next) => {
  try {
    await ensureD4Schema();
    const { rows: supRows } = await query('SELECT * FROM suppliers WHERE id=$1', [req.params.id]);
    if (!supRows[0]) throw new HttpError(404, 'NOT_FOUND', 'المورد غير موجود');

    const { rows: entries } = await query(
      `SELECT * FROM party_ledger
       WHERE party_type='supplier' AND party_id=$1
       ORDER BY created_at ASC, id ASC`,
      [req.params.id]
    );

    res.json({
      supplier: toClient(supRows[0]),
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
