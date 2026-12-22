const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { addMoney, subMoney, roundMoney } = require('../lib/money');
const { requireString, optionalString, requirePositiveNumber, requireEnum } = require('../lib/validate');
const { withIdempotency } = require('../lib/idempotency');
const { writeAudit } = require('../lib/userAuth');
const { ensureD3Schema } = require('../lib/d3Schema');
const { notify, money, moneyEn } = require('../lib/notify');
const { ensureLoyaltySchema } = require('../lib/loyaltySchema');
const { isLoyaltyEnabled, getLoyaltySettings, expireCustomerPointsIfNeeded } = require('../lib/loyaltyService');
const { normalizePhone } = require('../../core/loyalty/engine.mjs');

const toClient = r => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  address: r.address,
  balance: parseFloat(r.balance || 0),
  pointsBalance: Number(r.points_balance || 0),
  ordersCount: Number(r.orders_count || 0),
  totalSpent: parseFloat(r.total_spent || 0),
  lastOrderAt: r.last_order_at || null,
});

router.get('/', async (_req, res, next) => {
  try {
    await ensureLoyaltySchema();
    const { rows } = await query('SELECT * FROM customers ORDER BY name');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureLoyaltySchema();
    const d = req.body || {};
    const id = requireString(d.id || `cust-${crypto.randomUUID()}`, 'id');
    const name = requireString(d.name, 'name');
    const phone = optionalString(d.phone, 'phone', { max: 50 });
    const phoneNorm = normalizePhone(phone) || null;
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
          'UPDATE customers SET name=$2, phone=$3, phone_normalized=$4, address=$5, updated_at=NOW() WHERE id=$1',
          [id, name, phone, phoneNorm, address]
        );
      } else {
        await tx.query(
          'INSERT INTO customers (id, name, phone, phone_normalized, address, balance) VALUES ($1,$2,$3,$4,$5,$6)',
          [id, name, phone, phoneNorm, address, initialBalance]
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

    let customerName = '';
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

          customerName = cust.name;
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

    // customerName stays empty when this is a repeat of a request that was already processed.
    await notify(req, customerName ? [{
      kind: 'customer_collect', ref: id, type: 'success',
      titleAr: `تحصيل ${money(amount)}`, titleEn: `Collected ${moneyEn(amount)}`,
      messageAr: `من ${customerName}، الباقي عليه ${money(result.body.balance)}`,
      messageEn: `From ${customerName}, ${moneyEn(result.body.balance)} still due`,
    }] : []);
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

router.get('/:id/points', async (req, res, next) => {
  try {
    await ensureLoyaltySchema();
    const customerId = req.params.id;
    const data = await withTransaction(async tx => {
      const { rows: custRows } = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [customerId]);
      if (!custRows[0]) throw new HttpError(404, 'NOT_FOUND', 'العميل غير موجود');
      const settings = await getLoyaltySettings(tx);
      const cust = await expireCustomerPointsIfNeeded(tx, custRows[0], settings, new Date().toISOString(), req.user.id);
      const { rows: entries } = await tx.query(
        'SELECT * FROM loyalty_ledger WHERE customer_id=$1 ORDER BY created_at DESC, id DESC',
        [customerId]
      );
      return {
        customerId: cust.id,
        pointsBalance: Number(cust.points_balance || 0),
        ordersCount: Number(cust.orders_count || 0),
        totalSpent: parseFloat(cust.total_spent || 0),
        lastOrderAt: cust.last_order_at || null,
        entries: entries.map(e => ({
          id: e.id,
          saleId: e.sale_id,
          type: e.type,
          points: Number(e.points || 0),
          balanceAfter: Number(e.balance_after || 0),
          ruleId: e.rule_id,
          ruleVersion: e.rule_version,
          reason: e.reason,
          userId: e.user_id,
          createdAt: e.created_at,
        })),
      };
    });
    res.json(data);
  } catch (e) { next(e); }
});

router.post('/:id/points/adjust', async (req, res, next) => {
  try {
    if (!(await isLoyaltyEnabled())) {
      throw new HttpError(403, 'FEATURE_DISABLED', 'قسم الولاء مقفول من إدارة النظام.');
    }
    await ensureLoyaltySchema();
    const customerId = req.params.id;
    const d = req.body || {};
    const id = requireString(d.id || crypto.randomUUID(), 'id');
    const points = Math.trunc(Number(d.points));
    if (!Number.isFinite(points) || points === 0) {
      throw new HttpError(422, 'VALIDATION', 'عدد النقاط يجب أن يكون رقمًا صحيحًا غير صفر', { points: 'غير صالح' });
    }
    const reason = requireString(d.reason, 'reason');
    const kind = d.type === 'opening' ? 'opening' : 'adjust';

    const result = await withTransaction(async tx => {
      return withIdempotency(tx, { id: `pts-adj:${id}`, kind: 'loyalty.adjust', payload: { id, customerId, points, reason, kind } }, async () => {
        const { rows: custRows } = await tx.query('SELECT * FROM customers WHERE id=$1 FOR UPDATE', [customerId]);
        const cust = custRows[0];
        if (!cust) throw new HttpError(404, 'NOT_FOUND', 'العميل غير موجود');
        const nextBalance = Number(cust.points_balance || 0) + points;
        await tx.query('UPDATE customers SET points_balance=$2, updated_at=NOW() WHERE id=$1', [customerId, nextBalance]);
        const entryId = `ll-adj-${id}`;
        await tx.query(
          `INSERT INTO loyalty_ledger (id, customer_id, sale_id, type, points, balance_after, reason, user_id, created_at)
           VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,NOW())`,
          [entryId, customerId, kind, points, nextBalance, reason, req.user.id]
        );
        await writeAudit(tx, req.user, 'loyalty.points.adjust', 'customer', customerId, {
          points, balanceAfter: nextBalance, reason, kind,
        });
        return { ok: true, id: entryId, customerId, points, balanceAfter: nextBalance, reason, type: kind };
      });
    });
    res.status(result.status).json(result.body);
  } catch (e) { next(e); }
});

module.exports = router;
