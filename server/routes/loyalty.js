const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { requireString, requireEnum } = require('../lib/validate');
const { writeAudit } = require('../lib/userAuth');
const { ensureLoyaltySchema } = require('../lib/loyaltySchema');
const {
  isLoyaltyEnabled,
  getLoyaltySettings,
  getLatestLoyaltyRules,
  getCustomerGroupIds,
  mapRuleRow,
} = require('../lib/loyaltyService');
const { evaluateLoyalty } = require('../../core/loyalty/engine.mjs');

router.use(async (_req, _res, next) => {
  try {
    if (!(await isLoyaltyEnabled())) {
      return next(new HttpError(403, 'FEATURE_DISABLED', 'قسم الولاء مقفول من إدارة النظام.'));
    }
    await ensureLoyaltySchema();
    next();
  } catch (e) { next(e); }
});

router.get('/settings', async (_req, res, next) => {
  try {
    const settings = await getLoyaltySettings({ query });
    res.json(settings);
  } catch (e) { next(e); }
});

router.put('/settings', async (req, res, next) => {
  try {
    const d = req.body || {};
    const earnRate = Number(d.earnRate ?? 10);
    const pointValue = Number(d.pointValue ?? 0.5);
    const minRedeem = Math.floor(Number(d.minRedeem ?? 20));
    const maxRedeemPct = Number(d.maxRedeemPct ?? 50);
    const expireMonths = Math.floor(Number(d.expireMonths ?? 12));
    const earnSources = Array.isArray(d.earnSources) ? d.earnSources : ['pos', 'table', 'split', 'gaming', 'qr'];

    if (!Number.isFinite(earnRate) || earnRate < 0) throw new HttpError(422, 'VALIDATION', 'معدل الكسب غير صالح');
    if (!Number.isFinite(pointValue) || pointValue < 0) throw new HttpError(422, 'VALIDATION', 'قيمة النقطة غير صالحة');
    if (!Number.isFinite(minRedeem) || minRedeem < 0) throw new HttpError(422, 'VALIDATION', 'الحد الأدنى للاستبدال غير صالح');
    if (!Number.isFinite(maxRedeemPct) || maxRedeemPct < 0 || maxRedeemPct > 100) throw new HttpError(422, 'VALIDATION', 'الحد الأقصى للاستبدال غير صالح');
    if (!Number.isFinite(expireMonths) || expireMonths < 0) throw new HttpError(422, 'VALIDATION', 'مدة الانتهاء غير صالحة');

    const saved = await withTransaction(async tx => {
      await tx.query(
        `INSERT INTO loyalty_settings (id, earn_rate, point_value, min_redeem, max_redeem_pct, expire_months, earn_sources, updated_at)
         VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (id) DO UPDATE SET
           earn_rate=$1, point_value=$2, min_redeem=$3, max_redeem_pct=$4, expire_months=$5, earn_sources=$6, updated_at=NOW()`,
        [earnRate, pointValue, minRedeem, maxRedeemPct, expireMonths, JSON.stringify(earnSources)]
      );
      await writeAudit(tx, req.user, 'loyalty.settings.update', 'loyalty_settings', '1', {
        earnRate, pointValue, minRedeem, maxRedeemPct, expireMonths, earnSources,
      });
      return getLoyaltySettings(tx);
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.get('/rules', async (_req, res, next) => {
  try {
    const rules = await getLatestLoyaltyRules({ query }, { activeOnly: false });
    res.json(rules);
  } catch (e) { next(e); }
});

function validateRuleInput(d) {
  const name = requireString(d.name, 'name');
  const scopeType = requireEnum(d.scopeType || 'all', 'scopeType', ['all', 'customers', 'groups']);
  const scopeIds = Array.isArray(d.scopeIds) ? d.scopeIds.map(String) : [];
  const conditionType = requireEnum(d.conditionType || 'none', 'conditionType', ['none', 'min_orders', 'every_nth', 'min_spent', 'min_invoice']);
  const conditionValue = Number(d.conditionValue ?? 0);
  if (!Number.isFinite(conditionValue) || conditionValue < 0) {
    throw new HttpError(422, 'VALIDATION', 'قيمة الشرط غير صالحة', { conditionValue: 'غير صالحة' });
  }
  const rewardType = requireEnum(d.rewardType, 'rewardType', ['percent', 'fixed', 'bonus_points', 'multiplier']);
  const rewardValue = Number(d.rewardValue ?? 0);
  if (!Number.isFinite(rewardValue) || rewardValue <= 0) {
    throw new HttpError(422, 'VALIDATION', 'قيمة المكافأة غير صالحة', { rewardValue: 'غير صالحة' });
  }
  if (rewardType === 'percent' && rewardValue > 100) {
    throw new HttpError(422, 'VALIDATION', 'نسبة الخصم لا تتجاوز 100%', { rewardValue: 'أكبر من 100' });
  }
  const maxDiscount = Number(d.maxDiscount ?? 0);
  if (!Number.isFinite(maxDiscount) || maxDiscount < 0) {
    throw new HttpError(422, 'VALIDATION', 'الحد الأقصى للخصم غير صالح', { maxDiscount: 'غير صالح' });
  }
  const sources = Array.isArray(d.sources) ? d.sources.map(String) : [];
  const stackable = Boolean(d.stackable);
  const priority = Math.floor(Number(d.priority ?? 0));
  const startsAt = d.startsAt || null;
  const endsAt = d.endsAt || null;
  const active = d.active !== false;
  return { name, scopeType, scopeIds, conditionType, conditionValue, rewardType, rewardValue, maxDiscount, sources, stackable, priority, startsAt, endsAt, active };
}

router.post('/rules', async (req, res, next) => {
  try {
    const d = req.body || {};
    const id = requireString(d.id || `lrule-${crypto.randomUUID().slice(0, 8)}`, 'id');
    const v = validateRuleInput(d);

    const saved = await withTransaction(async tx => {
      const { rows: existing } = await tx.query('SELECT MAX(version) AS max_v FROM loyalty_rules WHERE id=$1', [id]);
      const nextVersion = Number(existing[0]?.max_v || 0) + 1;
      await tx.query(
        `INSERT INTO loyalty_rules (
           id, version, name, scope_type, scope_ids, condition_type, condition_value,
           reward_type, reward_value, max_discount, sources, stackable, priority,
           starts_at, ends_at, active, created_by, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW())`,
        [
          id, nextVersion, v.name, v.scopeType, JSON.stringify(v.scopeIds),
          v.conditionType, v.conditionValue, v.rewardType, v.rewardValue, v.maxDiscount,
          JSON.stringify(v.sources), v.stackable, v.priority, v.startsAt, v.endsAt, v.active,
          req.user.id,
        ]
      );
      await writeAudit(tx, req.user, 'loyalty.rule.create', 'loyalty_rule', id, { version: nextVersion, ...v });
      const { rows } = await tx.query('SELECT * FROM loyalty_rules WHERE id=$1 AND version=$2', [id, nextVersion]);
      return mapRuleRow(rows[0]);
    });
    res.json(saved);
  } catch (e) { next(e); }
});

// L-Q9: Editing a rule ALWAYS inserts a new version so historical invoices keep their exact rule version.
router.put('/rules/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    const v = validateRuleInput(req.body || {});
    const saved = await withTransaction(async tx => {
      const { rows: existing } = await tx.query('SELECT MAX(version) AS max_v FROM loyalty_rules WHERE id=$1', [id]);
      const prevMax = Number(existing[0]?.max_v || 0);
      if (prevMax === 0) throw new HttpError(404, 'NOT_FOUND', 'القاعدة غير موجودة');
      const nextVersion = prevMax + 1;
      await tx.query(
        `INSERT INTO loyalty_rules (
           id, version, name, scope_type, scope_ids, condition_type, condition_value,
           reward_type, reward_value, max_discount, sources, stackable, priority,
           starts_at, ends_at, active, created_by, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW())`,
        [
          id, nextVersion, v.name, v.scopeType, JSON.stringify(v.scopeIds),
          v.conditionType, v.conditionValue, v.rewardType, v.rewardValue, v.maxDiscount,
          JSON.stringify(v.sources), v.stackable, v.priority, v.startsAt, v.endsAt, v.active,
          req.user.id,
        ]
      );
      await writeAudit(tx, req.user, 'loyalty.rule.update', 'loyalty_rule', id, { version: nextVersion, ...v });
      const { rows } = await tx.query('SELECT * FROM loyalty_rules WHERE id=$1 AND version=$2', [id, nextVersion]);
      return mapRuleRow(rows[0]);
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.get('/groups', async (_req, res, next) => {
  try {
    const { rows: groups } = await query('SELECT * FROM customer_groups ORDER BY name');
    const { rows: members } = await query('SELECT group_id, customer_id FROM customer_group_members');
    const memMap = new Map();
    for (const m of members) {
      if (!memMap.has(m.group_id)) memMap.set(m.group_id, []);
      memMap.get(m.group_id).push(m.customer_id);
    }
    res.json(groups.map(g => ({ id: g.id, name: g.name, customerIds: memMap.get(g.id) || [] })));
  } catch (e) { next(e); }
});

router.post('/groups', async (req, res, next) => {
  try {
    const d = req.body || {};
    const id = requireString(d.id || `grp-${crypto.randomUUID().slice(0, 8)}`, 'id');
    const name = requireString(d.name, 'name');
    const customerIds = Array.isArray(d.customerIds) ? d.customerIds.map(String) : [];

    await withTransaction(async tx => {
      await tx.query(
        'INSERT INTO customer_groups (id, name) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET name=$2',
        [id, name]
      );
      await tx.query('DELETE FROM customer_group_members WHERE group_id=$1', [id]);
      for (const cid of new Set(customerIds)) {
        await tx.query(
          'INSERT INTO customer_group_members (group_id, customer_id) VALUES ($1,$2) ON CONFLICT (group_id, customer_id) DO NOTHING',
          [id, cid]
        );
      }
      await writeAudit(tx, req.user, 'loyalty.group.save', 'customer_group', id, { name, count: customerIds.length });
    });
    res.json({ id, name, customerIds });
  } catch (e) { next(e); }
});

router.post('/quote', async (req, res, next) => {
  try {
    const d = req.body || {};
    const customerId = d.customerId ? String(d.customerId) : null;
    const subtotal = Number(d.subtotal || 0);
    const source = d.source || 'pos';
    const redeemPoints = Number(d.redeemPoints || 0);
    const manualDiscount = Number(d.manualDiscount || 0);
    const manualDiscountType = d.manualDiscountType === 'percent' ? 'percent' : 'fixed';
    const manualDiscountValue = d.manualDiscountValue !== undefined ? Number(d.manualDiscountValue) : null;

    const settings = await getLoyaltySettings({ query });
    const rules = await getLatestLoyaltyRules({ query }, { activeOnly: true });

    let customer = null;
    if (customerId) {
      const { rows } = await query('SELECT * FROM customers WHERE id=$1', [customerId]);
      if (rows[0]) {
        const groupIds = await getCustomerGroupIds({ query }, customerId);
        customer = {
          id: rows[0].id,
          name: rows[0].name,
          groupIds,
          ordersCount: Number(rows[0].orders_count || 0),
          totalSpent: parseFloat(rows[0].total_spent || 0),
          pointsBalance: Number(rows[0].points_balance || 0),
        };
      }
    }

    const evaluation = evaluateLoyalty({
      rules,
      settings,
      customer,
      sale: { subtotal, source, at: new Date().toISOString() },
      manualDiscount,
      manualDiscountType,
      manualDiscountValue,
      redeemPoints,
    });
    res.json({ customer, settings, evaluation });
  } catch (e) { next(e); }
});

router.get('/report', async (_req, res, next) => {
  try {
    const settings = await getLoyaltySettings({ query });
    const [ordRes, custRes, ledRes] = await Promise.all([
      query("SELECT id, customer_id, loyalty_discount, points_redeemed, points_redeem_value, points_earned, loyalty_applied, loyalty_mismatch FROM orders WHERE status='completed'"),
      query('SELECT id, name, phone, points_balance, orders_count, total_spent FROM customers ORDER BY total_spent DESC'),
      query('SELECT type, points FROM loyalty_ledger'),
    ]);

    const byRule = new Map();
    let totalLoyaltyDiscountP = 0;
    let mismatchCount = 0;
    for (const o of ordRes.rows) {
      totalLoyaltyDiscountP += Math.round(parseFloat(o.loyalty_discount || 0) * 100);
      if (o.loyalty_mismatch) mismatchCount += 1;
      const applied = typeof o.loyalty_applied === 'string' ? JSON.parse(o.loyalty_applied || '[]') : (o.loyalty_applied || []);
      for (const a of applied) {
        const key = `${a.id}@v${a.version || 1}`;
        const cur = byRule.get(key) || { id: a.id, version: a.version || 1, name: a.name, count: 0, amountP: 0 };
        cur.count += 1;
        cur.amountP += Math.round(Number(a.amount || 0) * 100);
        byRule.set(key, cur);
      }
    }

    let pointsEarnedTotal = 0;
    let pointsRedeemedTotal = 0;
    for (const l of ledRes.rows) {
      if (l.type === 'earn' || l.type === 'bonus' || l.type === 'opening') pointsEarnedTotal += Number(l.points || 0);
      if (l.type === 'redeem') pointsRedeemedTotal += Math.abs(Number(l.points || 0));
    }

    const totalOutstandingPoints = custRes.rows.reduce((s, c) => s + Math.max(0, Number(c.points_balance || 0)), 0);
    const outstandingLiability = Math.round(totalOutstandingPoints * settings.pointValue * 100) / 100;

    res.json({
      totalLoyaltyDiscount: totalLoyaltyDiscountP / 100,
      pointsEarnedTotal,
      pointsRedeemedTotal,
      totalOutstandingPoints,
      outstandingLiability,
      mismatchCount,
      byRule: [...byRule.values()].map(r => ({ ...r, amount: r.amountP / 100 })),
      topCustomers: custRes.rows.slice(0, 20).map(c => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        pointsBalance: Number(c.points_balance || 0),
        ordersCount: Number(c.orders_count || 0),
        totalSpent: parseFloat(c.total_spent || 0),
      })),
    });
  } catch (e) { next(e); }
});

module.exports = router;
