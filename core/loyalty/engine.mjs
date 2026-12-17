/**
 * Pure Loyalty Engine (Batch L — L.2).
 * Shared by both server (Node) and browser (React). Zero DB or I/O dependencies.
 * All monetary calculations use integer piasters.
 */

const toP = n => Math.round((Number(n) || 0) * 100);
const fromP = p => Math.round(p) / 100;

export const DEFAULT_LOYALTY_SETTINGS = {
  earnRate: 10,          // 10 EGP = 1 point (floor)
  pointValue: 0.5,       // 1 point = 0.50 EGP
  minRedeem: 20,         // minimum 20 points to redeem
  maxRedeemPct: 50,      // max 50% of invoice after discounts
  expireMonths: 12,      // 12 months inactivity expiry (0 = never)
  earnSources: ['pos', 'table', 'split', 'gaming', 'qr'],
};

/** L-Q12: Normalize phone number to digits only (Egypt 01... format when +20/0020 given). */
export function normalizePhone(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/\D+/g, '');
  if (digits.startsWith('0020')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = '0' + digits.slice(2);
  return digits;
}

/** Human-readable Arabic summary of a loyalty rule for the Owner UI. */
export function describeRuleAr(r) {
  const who = r.scopeType === 'customers'
    ? 'عملاء محددين'
    : r.scopeType === 'groups'
      ? 'مجموعة عملاء'
      : 'أي عميل';
  const when = r.conditionType === 'min_orders'
    ? `من طلبه رقم ${r.conditionValue}`
    : r.conditionType === 'every_nth'
      ? `كل طلب رقم ${r.conditionValue}`
      : r.conditionType === 'min_spent'
        ? `بعد صرف ${r.conditionValue} ج.م`
        : r.conditionType === 'min_invoice'
          ? `لو الفاتورة ≥ ${r.conditionValue} ج.م`
          : 'دايمًا';
  const reward = r.rewardType === 'percent'
    ? `خصم ${r.rewardValue}%`
    : r.rewardType === 'fixed'
      ? `خصم ${r.rewardValue} ج.م`
      : r.rewardType === 'bonus_points'
        ? `+${r.rewardValue} نقطة`
        : `نقاط ×${r.rewardValue}`;
  const cap = Number(r.maxDiscount || 0) > 0 ? `، بحد أقصى ${r.maxDiscount} ج.م` : '';
  return `${who} ${when} ياخد ${reward}${cap}`;
}

function ruleMatchesScope(rule, customer) {
  const scopeType = rule.scopeType || rule.scope_type || 'all';
  const scopeIds = Array.isArray(rule.scopeIds ?? rule.scope_ids) ? (rule.scopeIds ?? rule.scope_ids) : [];
  if (scopeType === 'all') return true;
  if (scopeType === 'customers') return scopeIds.includes(customer.id);
  if (scopeType === 'groups') {
    const gids = Array.isArray(customer.groupIds) ? customer.groupIds : [];
    return scopeIds.some(id => gids.includes(id));
  }
  return false;
}

function ruleMatchesWindowAndSource(rule, sale) {
  if (rule.active === false) return false;
  const atMs = sale?.at ? new Date(sale.at).getTime() : Date.now();
  const startsAt = rule.startsAt ?? rule.starts_at;
  const endsAt = rule.endsAt ?? rule.ends_at;
  if (startsAt && !Number.isNaN(new Date(startsAt).getTime()) && atMs < new Date(startsAt).getTime()) return false;
  if (endsAt && !Number.isNaN(new Date(endsAt).getTime()) && atMs > new Date(endsAt).getTime()) return false;
  const sources = Array.isArray(rule.sources) ? rule.sources : [];
  if (sources.length > 0 && sale?.source && !sources.includes(sale.source)) return false;
  return true;
}

function ruleMatchesCondition(rule, customer, subtotalP, nextOrderNum) {
  const condType = rule.conditionType || rule.condition_type || 'none';
  const condVal = Number(rule.conditionValue ?? rule.condition_value ?? 0);
  if (condType === 'none') return true;
  if (condType === 'min_orders') return nextOrderNum >= condVal;
  if (condType === 'every_nth') return condVal > 0 && nextOrderNum % condVal === 0;
  if (condType === 'min_spent') return toP(customer.totalSpent || 0) >= toP(condVal);
  if (condType === 'min_invoice') return subtotalP >= toP(condVal);
  return false;
}

function computeRuleDiscountPiasters(rule, subtotalP) {
  const rewardType = rule.rewardType || rule.reward_type;
  const rewardVal = Number(rule.rewardValue ?? rule.reward_value ?? 0);
  if (rewardVal <= 0 || subtotalP <= 0) return 0;
  let discP = 0;
  if (rewardType === 'percent') {
    const pct = Math.min(100, Math.max(0, rewardVal));
    discP = Math.round((subtotalP * pct) / 100);
  } else if (rewardType === 'fixed') {
    discP = toP(rewardVal);
  }
  const maxDisc = Number(rule.maxDiscount ?? rule.max_discount ?? 0);
  if (maxDisc > 0) {
    discP = Math.min(discP, toP(maxDisc));
  }
  return Math.min(subtotalP, Math.max(0, discP));
}

/**
 * Core pure loyalty evaluation function (LOYALTY_PLAN.md §4.2).
 */
export function evaluateLoyalty({
  rules = [],
  settings = DEFAULT_LOYALTY_SETTINGS,
  customer = null,
  sale = { subtotal: 0, source: 'pos', at: new Date().toISOString() },
  manualDiscount = 0,
  manualDiscountType = 'fixed',
  manualDiscountValue = null,
  redeemPoints = 0,
} = {}) {
  const cfg = { ...DEFAULT_LOYALTY_SETTINGS, ...(settings || {}) };
  const subtotalP = Math.max(0, toP(sale?.subtotal || 0));
  const errors = [];

  if (!customer || !customer.id) {
    let manP = 0;
    if (manualDiscountValue !== null && manualDiscountValue !== undefined) {
      manP = manualDiscountType === 'percent'
        ? Math.min(subtotalP, Math.round((subtotalP * Math.min(100, Math.max(0, Number(manualDiscountValue)))) / 100))
        : Math.min(subtotalP, Math.max(0, toP(manualDiscountValue)));
    } else {
      manP = Math.min(subtotalP, Math.max(0, toP(manualDiscount)));
    }
    if (Number(redeemPoints || 0) > 0) {
      errors.push({ code: 'NO_CUSTOMER', message: 'يجب اختيار عميل لاستبدال النقاط' });
    }
    return {
      loyaltyDiscount: 0,
      manualDiscount: fromP(manP),
      applied: [],
      redeemPoints: 0,
      redeemValue: 0,
      netPayable: fromP(Math.max(0, subtotalP - manP)),
      pointsEarned: 0,
      nextReward: null,
      errors,
    };
  }

  // L-Q2: order number = completed orders before this one + 1
  const nextOrderNum = Math.max(0, Math.floor(Number(customer.ordersCount || 0))) + 1;
  const eligibleRules = (Array.isArray(rules) ? rules : []).filter(
    r => r && ruleMatchesWindowAndSource(r, sale) && ruleMatchesScope(r, customer)
  );
  const matchedRules = eligibleRules.filter(r => ruleMatchesCondition(r, customer, subtotalP, nextOrderNum));

  // Separate discount rules vs points rules (L-Q3)
  const nonStackableDiscounts = [];
  const stackableDiscounts = [];
  let pointsMultiplier = 1;
  let bonusPoints = 0;
  const appliedPointsRules = [];

  for (const r of matchedRules) {
    const rt = r.rewardType || r.reward_type;
    if (rt === 'percent' || rt === 'fixed') {
      const amountP = computeRuleDiscountPiasters(r, subtotalP);
      if (amountP > 0) {
        const entry = {
          id: r.id,
          version: Number(r.version || 1),
          name: r.name || r.id,
          rewardType: rt,
          rewardValue: Number(r.rewardValue ?? r.reward_value ?? 0),
          priority: Number(r.priority || 0),
          amountP,
        };
        if (r.stackable) stackableDiscounts.push(entry);
        else nonStackableDiscounts.push(entry);
      }
    } else if (rt === 'multiplier') {
      const mult = Number(r.rewardValue ?? r.reward_value ?? 1);
      if (mult > pointsMultiplier) {
        pointsMultiplier = mult;
        appliedPointsRules.push({
          id: r.id,
          version: Number(r.version || 1),
          name: r.name || r.id,
          rewardType: rt,
          rewardValue: mult,
          amount: 0,
        });
      }
    } else if (rt === 'bonus_points') {
      const pts = Math.max(0, Math.floor(Number(r.rewardValue ?? r.reward_value ?? 0)));
      if (pts > 0) {
        bonusPoints += pts;
        appliedPointsRules.push({
          id: r.id,
          version: Number(r.version || 1),
          name: r.name || r.id,
          rewardType: rt,
          rewardValue: pts,
          amount: 0,
        });
      }
    }
  }

  // L-Q3: Best single non-stackable discount + all stackable discounts
  const applied = [];
  let loyaltyDiscountP = 0;
  if (nonStackableDiscounts.length > 0) {
    nonStackableDiscounts.sort((a, b) => b.amountP - a.amountP || b.priority - a.priority || String(a.id).localeCompare(String(b.id)));
    const best = nonStackableDiscounts[0];
    loyaltyDiscountP += best.amountP;
    applied.push({
      id: best.id,
      version: best.version,
      name: best.name,
      rewardType: best.rewardType,
      rewardValue: best.rewardValue,
      amount: fromP(best.amountP),
    });
  }
  for (const st of stackableDiscounts) {
    const remainingCap = Math.max(0, subtotalP - loyaltyDiscountP);
    const actualP = Math.min(remainingCap, st.amountP);
    if (actualP > 0) {
      loyaltyDiscountP += actualP;
      applied.push({
        id: st.id,
        version: st.version,
        name: st.name,
        rewardType: st.rewardType,
        rewardValue: st.rewardValue,
        amount: fromP(actualP),
      });
    }
  }
  for (const pr of appliedPointsRules) {
    applied.push(pr);
  }

  // L-Q5: Order of operations: subtotal -> loyaltyDiscount -> manualDiscount -> redeemPoints
  const afterLoyaltyP = Math.max(0, subtotalP - loyaltyDiscountP);
  let manualDiscountP = 0;
  if (manualDiscountValue !== null && manualDiscountValue !== undefined) {
    const mv = Number(manualDiscountValue);
    if (Number.isFinite(mv) && mv > 0) {
      manualDiscountP = manualDiscountType === 'percent'
        ? Math.round((afterLoyaltyP * Math.min(100, Math.max(0, mv))) / 100)
        : toP(mv);
    }
  } else if (Number(manualDiscount || 0) > 0) {
    manualDiscountP = toP(manualDiscount);
  }
  manualDiscountP = Math.min(afterLoyaltyP, Math.max(0, manualDiscountP));
  const afterDiscountsP = Math.max(0, afterLoyaltyP - manualDiscountP);

  // Redemption validation & computation
  let reqRedeem = Number(redeemPoints || 0);
  let validRedeemPts = 0;
  let redeemValueP = 0;
  const custBalance = Math.floor(Number(customer.pointsBalance || 0));
  const minRedeem = Math.max(0, Math.floor(Number(cfg.minRedeem ?? 20)));
  const pointValueP = Math.max(0, toP(cfg.pointValue ?? 0.5));
  const maxRedeemPct = Math.min(100, Math.max(0, Number(cfg.maxRedeemPct ?? 50)));
  const maxRedeemValueP = Math.round((afterDiscountsP * maxRedeemPct) / 100);

  if (reqRedeem !== 0) {
    if (!Number.isInteger(reqRedeem) || reqRedeem < 0) {
      errors.push({ code: 'INVALID_REDEEM', message: 'عدد النقاط غير صالح' });
    } else if (custBalance <= 0) {
      errors.push({ code: 'NEGATIVE_OR_ZERO_BALANCE', message: 'رصيد النقاط لا يسمح بالاستبدال' });
    } else if (reqRedeem < minRedeem) {
      errors.push({ code: 'REDEEM_BELOW_MIN', message: `أقل عدد نقاط للاستبدال هو ${minRedeem}` });
    } else if (reqRedeem > custBalance) {
      errors.push({ code: 'INSUFFICIENT_POINTS', message: 'رصيد النقاط غير كافٍ' });
    } else {
      const candidateValP = reqRedeem * pointValueP;
      if (candidateValP > maxRedeemValueP) {
        errors.push({ code: 'REDEEM_ABOVE_MAX', message: `الاستبدال يتجاوز الحد الأقصى (${maxRedeemPct}% من الفاتورة)` });
      } else {
        validRedeemPts = reqRedeem;
        redeemValueP = candidateValP;
      }
    }
  }

  const netPayableP = Math.max(0, afterDiscountsP - redeemValueP);

  // L-Q6: Points earned on net payable after all discounts & redemption
  const earnSources = Array.isArray(cfg.earnSources) ? cfg.earnSources : DEFAULT_LOYALTY_SETTINGS.earnSources;
  const earnRateP = toP(cfg.earnRate ?? 10);
  let baseEarned = 0;
  if (earnRateP > 0 && (!sale?.source || earnSources.length === 0 || earnSources.includes(sale.source))) {
    baseEarned = Math.floor(netPayableP / earnRateP);
  }
  const pointsEarned = Math.floor(baseEarned * pointsMultiplier) + bonusPoints;

  // Compute max redeemable points suggestion for Cashier UI (§2.3)
  let maxRedeemablePoints = 0;
  if (custBalance >= minRedeem && pointValueP > 0 && maxRedeemValueP > 0) {
    const byCap = Math.floor(maxRedeemValueP / pointValueP);
    const maxAllowed = Math.min(custBalance, byCap);
    if (maxAllowed >= minRedeem) maxRedeemablePoints = maxAllowed;
  }

  // Next reward hint (e.g. "فاضل طلبين على الخصم الجاي")
  let nextReward = null;
  for (const r of eligibleRules) {
    const condType = r.conditionType || r.condition_type || 'none';
    const condVal = Number(r.conditionValue ?? r.condition_value ?? 0);
    let ordersLeft = null;
    if (condType === 'min_orders' && nextOrderNum < condVal) {
      ordersLeft = condVal - nextOrderNum;
    } else if (condType === 'every_nth' && condVal > 0 && nextOrderNum % condVal !== 0) {
      ordersLeft = condVal - (nextOrderNum % condVal);
    }
    if (ordersLeft !== null && ordersLeft > 0) {
      if (!nextReward || ordersLeft < nextReward.ordersLeft) {
        nextReward = { ruleId: r.id, ruleName: r.name, ordersLeft };
      }
    }
  }

  return {
    loyaltyDiscount: fromP(loyaltyDiscountP),
    manualDiscount: fromP(manualDiscountP),
    applied,
    redeemPoints: validRedeemPts,
    redeemValue: fromP(redeemValueP),
    netPayable: fromP(netPayableP),
    pointsEarned,
    maxRedeemablePoints,
    nextReward,
    errors,
  };
}
