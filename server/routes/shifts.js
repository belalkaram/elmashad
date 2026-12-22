const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { roundMoney } = require('../lib/money');
const { requireNumber, requireString } = require('../lib/validate');
const { writeAudit } = require('../lib/userAuth');
const { ensureD3Schema } = require('../lib/d3Schema');
const { notify, money, moneyEn } = require('../lib/notify');

const toClient = r => ({
  id: r.id,
  userId: r.user_id,
  userName: r.user_name,
  startTime: r.start_time,
  endTime: r.end_time,
  startBalance: parseFloat(r.start_balance || 0),
  endBalance: r.end_balance !== null && r.end_balance !== undefined ? parseFloat(r.end_balance) : undefined,
  expectedBalance: r.expected_balance !== null && r.expected_balance !== undefined ? parseFloat(r.expected_balance) : undefined,
  variance: r.variance !== null && r.variance !== undefined ? parseFloat(r.variance) : undefined,
  totalSales: parseFloat(r.total_sales || 0),
  netSales: parseFloat(r.net_sales ?? r.total_sales ?? 0),
  modifiedAfterClose: Boolean(r.modified_after_close),
  status: r.status,
});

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

router.get('/', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const ownOnly = req.user?.role === 'cashier' || Boolean(req.user?.ownShiftOnly);
    const { rows } = ownOnly
      ? await query('SELECT * FROM shifts WHERE user_id=$1 ORDER BY start_time DESC', [req.user.id])
      : await query('SELECT * FROM shifts ORDER BY start_time DESC');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/open', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const d = req.body || {};
    const id = requireString(d.id || `SH-${crypto.randomUUID()}`, 'id');
    const startBalance = roundMoney(requireNumber(d.startBalance ?? 0, 'startBalance', { min: 0 }));
    const startTime = d.startTime || new Date().toISOString();

    const created = await withTransaction(async tx => {
      const existing = await tx.query(
        "SELECT id FROM shifts WHERE user_id=$1 AND status='open'",
        [req.user.id]
      );
      if (existing.rows.length > 0) {
        throw new HttpError(409, 'SHIFT_ALREADY_OPEN', 'توجد وردية مفتوحة بالفعل لهذا المستخدم');
      }

      try {
        await tx.query(
          `INSERT INTO shifts (id, user_id, user_name, start_time, start_balance, total_sales, net_sales, status)
           VALUES ($1,$2,$3,$4,$5,0,0,'open')`,
          [id, req.user.id, req.user.name, startTime, startBalance]
        );
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new HttpError(409, 'SHIFT_ALREADY_OPEN', 'توجد وردية مفتوحة بالفعل لهذا المستخدم');
        }
        throw err;
      }

      await writeAudit(tx, req.user, 'shift.open', 'shift', id, { startBalance });
      const { rows } = await tx.query('SELECT * FROM shifts WHERE id=$1', [id]);
      return toClient(rows[0]);
    });

    await notify(req, [{
      kind: 'shift_open', ref: created.id, type: 'info',
      titleAr: `فتح وردية: ${created.userName}`, titleEn: `Shift opened: ${created.userName}`,
      messageAr: `العهدة ${money(created.startBalance)}`, messageEn: `Opening balance ${moneyEn(created.startBalance)}`,
    }]);
    res.json(created);
  } catch (e) { next(e); }
});

router.post('/:id/close', async (req, res, next) => {
  try {
    await ensureD3Schema();
    const shiftId = req.params.id;
    const d = req.body || {};
    const actualBalance = roundMoney(requireNumber(d.actualBalance ?? d.endBalance, 'actualBalance', { min: 0 }));
    const endTime = d.endTime || new Date().toISOString();

    let shiftOwner = '';
    const summary = await withTransaction(async tx => {
      const { rows: shiftRows } = await tx.query('SELECT * FROM shifts WHERE id=$1 FOR UPDATE', [shiftId]);
      const shift = shiftRows[0];
      if (!shift) {
        throw new HttpError(404, 'NOT_FOUND', 'الوردية غير موجودة');
      }
      if (shift.user_id !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'manager') {
        throw new HttpError(403, 'FORBIDDEN', 'لا يمكنك إغلاق وردية مستخدم آخر');
      }
      if (shift.status === 'closed') {
        throw new HttpError(409, 'SHIFT_ALREADY_CLOSED', 'الوردية مغلقة بالفعل');
      }
      shiftOwner = shift.user_name;

      const startBalance = roundMoney(parseFloat(shift.start_balance || 0));

      const { rows: movRows } = await tx.query(
        'SELECT kind, amount FROM cash_movements WHERE shift_id=$1',
        [shiftId]
      );
      let collections = 0;
      let expenses = 0;
      let supplierPayments = 0;
      let voids = 0;
      let drawerDelta = 0;
      for (const m of movRows) {
        const amt = parseFloat(m.amount || 0);
        drawerDelta += amt;
        if (m.kind === 'collection') collections += amt;
        else if (m.kind === 'expense') expenses += Math.abs(amt);
        else if (m.kind === 'supplier_payment') supplierPayments += Math.abs(amt);
        else if (m.kind === 'void') voids += Math.abs(amt);
      }

      const expectedBalance = roundMoney(startBalance + drawerDelta);
      const variance = roundMoney(actualBalance - expectedBalance);

      const { rows: orderRows } = await tx.query(
        'SELECT payment_method, total, status FROM orders WHERE shift_id=$1',
        [shiftId]
      );
      let cashSales = 0;
      let instapaySales = 0;
      let creditSales = 0;
      let netSales = 0;
      for (const o of orderRows) {
        if (o.status !== 'completed') continue;
        const t = parseFloat(o.total || 0);
        netSales += t;
        const pm = String(o.payment_method || '').toLowerCase();
        if (pm === 'cash') cashSales += t;
        else if (pm === 'instapay' || pm === 'card') instapaySales += t;
        else if (pm === 'credit') creditSales += t;
      }

      netSales = roundMoney(netSales);
      cashSales = roundMoney(cashSales);
      instapaySales = roundMoney(instapaySales);
      creditSales = roundMoney(creditSales);
      collections = roundMoney(collections);
      expenses = roundMoney(expenses);
      supplierPayments = roundMoney(supplierPayments);
      voids = roundMoney(voids);

      await tx.query(
        `UPDATE shifts
         SET status='closed', end_time=$2, end_balance=$3, expected_balance=$4,
             variance=$5, total_sales=$6, net_sales=$6, updated_at=NOW()
         WHERE id=$1`,
        [shiftId, endTime, actualBalance, expectedBalance, variance, netSales]
      );

      await writeAudit(tx, req.user, 'shift.close', 'shift', shiftId, {
        startBalance,
        expectedBalance,
        actualBalance,
        variance,
        netSales,
      });

      return {
        id: shiftId,
        status: 'closed',
        startBalance,
        expectedBalance,
        actualBalance,
        endBalance: actualBalance,
        variance,
        netSales,
        totalSales: netSales,
        cashSales,
        instapaySales,
        creditSales,
        collections,
        expenses,
        supplierPayments,
        voids,
        endTime,
      };
    });

    const { variance, netSales } = summary;
    const salesAr = `المبيعات ${money(netSales)}`;
    const salesEn = `Sales ${moneyEn(netSales)}`;
    await notify(req, [variance === 0
      ? {
        kind: 'shift_close', ref: shiftId, type: 'success',
        titleAr: `قفل وردية: ${shiftOwner}`, titleEn: `Shift closed: ${shiftOwner}`,
        messageAr: `${salesAr}، والدرج مظبوط`, messageEn: `${salesEn}, drawer balanced`,
      }
      : {
        kind: 'shift_variance', ref: shiftId, type: variance < 0 ? 'error' : 'warning',
        titleAr: `${variance < 0 ? 'عجز' : 'زيادة'} ${money(Math.abs(variance))} في وردية ${shiftOwner}`,
        titleEn: `${variance < 0 ? 'Shortage' : 'Surplus'} of ${moneyEn(Math.abs(variance))}: ${shiftOwner}`,
        messageAr: `${salesAr}. المتوقع ${money(summary.expectedBalance)} والفعلي ${money(summary.actualBalance)}`,
        messageEn: `${salesEn}. Expected ${moneyEn(summary.expectedBalance)}, counted ${moneyEn(summary.actualBalance)}`,
      }]);
    res.json(summary);
  } catch (e) { next(e); }
});

module.exports = router;
