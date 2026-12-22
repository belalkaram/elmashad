const crypto = require('crypto');
const router = require('express').Router();
const { withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { roundMoney } = require('../lib/money');
const { requireString, requirePositiveNumber } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD3Schema } = require('../lib/d3Schema');
const { notify, money, moneyEn } = require('../lib/notify');
const { businessDate } = require('../../core/businessDate.mjs');

router.post('/expense', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const shiftId = requireString(d.shiftId, 'shiftId');
    const amount = roundMoney(requirePositiveNumber(d.amount, 'amount'));
    const note = requireString(d.note, 'note');

    const result = await withTransaction(async tx => {
      return withIdempotency(tx, { id: `expense:${id}`, kind: 'cash.expense', payload: { id, shiftId, amount, note } }, async () => {
        const sRes = await tx.query('SELECT * FROM shifts WHERE id=$1 FOR UPDATE', [shiftId]);
        const shift = sRes.rows[0];
        if (!shift || shift.status !== 'open') {
          throw new HttpError(422, 'SHIFT_NOT_OPEN', 'يجب وجود وردية مفتوحة لصرف مصروف من الدرج', { shiftId: 'ليست مفتوحة' });
        }
        if (req.user.role !== 'admin' && req.user.role !== 'manager' && shift.user_id !== req.user.id) {
          throw new HttpError(403, 'FORBIDDEN', 'لا يمكنك الصرف من وردية مستخدم آخر');
        }

        const dateStr = businessDate(d.date || new Date());
        const perf = JSON.stringify({ id: req.user.id, name: req.user.name, role: req.user.role });

        await tx.query(
          `INSERT INTO cash_movements (id, shift_id, kind, amount, reference_id, note, user_id)
           VALUES ($1,$2,'expense',$3,$4,$5,$6)`,
          [`cm-exp-${id}`, shiftId, -amount, id, note, req.user.id]
        );
        await tx.query(
          `INSERT INTO treasury_transactions (id, type, category, amount, date, description, reference_id, performed_by, account, shift_id, is_legacy)
           VALUES ($1,'expense','drawer_expense',$2,$3,$4,$5,$6,'cash',$7,false)`,
          [`tr-exp-${id}`, amount, dateStr, note, id, perf, shiftId]
        );

        await writeAudit(tx, req.user, 'cash.expense', 'cash_movement', id, { shiftId, amount, note });

        return { ok: true, id, shiftId, amount, note, date: dateStr };
      });
    });

    const by = req.user.name || req.user.username;
    await notify(req, [{
      kind: 'cash_expense', ref: id, type: 'info',
      titleAr: `مصروف من الدرج: ${money(amount)}`, titleEn: `Drawer expense: ${moneyEn(amount)}`,
      messageAr: `${note} (${by})`, messageEn: `${note} (${by})`,
    }]);
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
