const crypto = require('crypto');
const { loadCore, readConfig } = require('../platform/store');
const { DEFAULT_LOYALTY_SETTINGS } = require('../../core/loyalty/engine.mjs');

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

async function isLoyaltyEnabled() {
  const { effectiveFeatures } = await loadCore();
  const { config } = await readConfig();
  return effectiveFeatures(config).has('page:loyalty');
}

function mapSettingsRow(r) {
  if (!r) return { ...DEFAULT_LOYALTY_SETTINGS };
  return {
    earnRate: parseFloat(r.earn_rate ?? DEFAULT_LOYALTY_SETTINGS.earnRate),
    pointValue: parseFloat(r.point_value ?? DEFAULT_LOYALTY_SETTINGS.pointValue),
    minRedeem: Number(r.min_redeem ?? DEFAULT_LOYALTY_SETTINGS.minRedeem),
    maxRedeemPct: parseFloat(r.max_redeem_pct ?? DEFAULT_LOYALTY_SETTINGS.maxRedeemPct),
    expireMonths: Number(r.expire_months ?? DEFAULT_LOYALTY_SETTINGS.expireMonths),
    earnSources: parseJson(r.earn_sources, DEFAULT_LOYALTY_SETTINGS.earnSources),
  };
}

function mapRuleRow(r) {
  return {
    id: r.id,
    version: Number(r.version || 1),
    name: r.name,
    scopeType: r.scope_type || 'all',
    scopeIds: parseJson(r.scope_ids, []),
    conditionType: r.condition_type || 'none',
    conditionValue: parseFloat(r.condition_value || 0),
    rewardType: r.reward_type,
    rewardValue: parseFloat(r.reward_value || 0),
    maxDiscount: parseFloat(r.max_discount || 0),
    sources: parseJson(r.sources, []),
    stackable: Boolean(r.stackable),
    priority: Number(r.priority || 0),
    startsAt: r.starts_at || null,
    endsAt: r.ends_at || null,
    active: Boolean(r.active),
    createdBy: r.created_by || null,
    createdAt: r.created_at || null,
  };
}

async function getLoyaltySettings(db) {
  const { rows } = await db.query('SELECT * FROM loyalty_settings WHERE id=1');
  return mapSettingsRow(rows[0]);
}

async function getLatestLoyaltyRules(db, { activeOnly = false } = {}) {
  const { rows } = await db.query('SELECT * FROM loyalty_rules ORDER BY id, version DESC');
  const latestById = new Map();
  for (const r of rows) {
    if (!latestById.has(r.id)) {
      latestById.set(r.id, mapRuleRow(r));
    }
  }
  const list = [...latestById.values()];
  return activeOnly ? list.filter(r => r.active) : list;
}

async function getCustomerGroupIds(db, customerId) {
  if (!customerId) return [];
  const { rows } = await db.query('SELECT group_id FROM customer_group_members WHERE customer_id=$1', [customerId]);
  return rows.map(r => r.group_id);
}

/**
 * Lazy points expiry (LOYALTY_PLAN.md §4.3):
 * If expireMonths > 0 and customer has positive points and last_order_at is older than expireMonths,
 * append a single `expire` ledger row and zero points_balance.
 */
async function expireCustomerPointsIfNeeded(tx, customerRow, settings, nowIso, userId = 'system') {
  const expireMonths = Number(settings?.expireMonths ?? 0);
  const balance = Number(customerRow?.points_balance || 0);
  if (expireMonths <= 0 || balance <= 0 || !customerRow?.last_order_at) {
    return customerRow;
  }
  const lastMs = new Date(customerRow.last_order_at).getTime();
  const nowDate = new Date(nowIso || Date.now());
  if (Number.isNaN(lastMs) || Number.isNaN(nowDate.getTime())) return customerRow;

  const cutoff = new Date(nowDate);
  cutoff.setMonth(cutoff.getMonth() - expireMonths);
  if (lastMs >= cutoff.getTime()) return customerRow;

  const entryId = `ll-exp-${customerRow.id}-${crypto.randomUUID().slice(0, 8)}`;
  await tx.query(
    `INSERT INTO loyalty_ledger (id, customer_id, sale_id, type, points, balance_after, reason, user_id, created_at)
     VALUES ($1,$2,NULL,'expire',$3,0,$4,$5,$6)`,
    [entryId, customerRow.id, -balance, `انتهاء صلاحية النقاط بعد ${expireMonths} شهر بدون شراء`, userId, nowDate.toISOString()]
  );
  await tx.query('UPDATE customers SET points_balance=0, updated_at=NOW() WHERE id=$1', [customerRow.id]);
  return { ...customerRow, points_balance: 0 };
}

module.exports = {
  isLoyaltyEnabled,
  mapSettingsRow,
  mapRuleRow,
  getLoyaltySettings,
  getLatestLoyaltyRules,
  getCustomerGroupIds,
  expireCustomerPointsIfNeeded,
};
