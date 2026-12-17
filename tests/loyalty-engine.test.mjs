import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLoyalty, normalizePhone, describeRuleAr, DEFAULT_LOYALTY_SETTINGS } from '../core/loyalty/engine.mjs';

test('L.2 engine: phone normalization & Arabic rule descriptions', () => {
  assert.equal(normalizePhone('+20 10-1234-5678'), '01012345678');
  assert.equal(normalizePhone('00201122334455'), '01122334455');
  assert.equal(normalizePhone('012 345 6789'), '0123456789');
  assert.match(describeRuleAr({
    id: 'r1', name: 'A', scopeType: 'all', scopeIds: [],
    conditionType: 'min_orders', conditionValue: 5,
    rewardType: 'percent', rewardValue: 5, maxDiscount: 50,
  }), /5%.*50/);
});

test('L.2 engine: all scopes, conditions, rewards, stacking, caps, dates, sources, redemption errors, and nextReward', () => {
  const rules = [
    { id: 'r-all-pct', version: 1, name: 'All 5%', scopeType: 'all', scopeIds: [], conditionType: 'min_orders', conditionValue: 5, rewardType: 'percent', rewardValue: 5, maxDiscount: 15, stackable: false, priority: 10, active: true },
    { id: 'r-grp-mult', version: 1, name: 'VIP x2', scopeType: 'groups', scopeIds: ['vip'], conditionType: 'min_spent', conditionValue: 500, rewardType: 'multiplier', rewardValue: 2, active: true },
    { id: 'r-stack-fix', version: 1, name: 'Big invoice 10', scopeType: 'all', scopeIds: [], conditionType: 'min_invoice', conditionValue: 200, rewardType: 'fixed', rewardValue: 10, stackable: true, active: true },
    { id: 'r-bonus', version: 1, name: 'Every 3rd +5pts', scopeType: 'all', scopeIds: [], conditionType: 'every_nth', conditionValue: 3, rewardType: 'bonus_points', rewardValue: 5, active: true },
    { id: 'r-expired', version: 1, name: 'Old', scopeType: 'all', scopeIds: [], conditionType: 'none', conditionValue: 0, rewardType: 'percent', rewardValue: 50, endsAt: '2020-01-01T00:00:00Z', active: true },
    { id: 'r-qr-only', version: 1, name: 'QR only', scopeType: 'all', scopeIds: [], conditionType: 'none', conditionValue: 0, rewardType: 'fixed', rewardValue: 30, sources: ['qr'], active: true },
  ];

  // VIP customer on 6th order (ordersCount=5 -> next=6, divisible by 3), totalSpent=600, subtotal=400
  // r-all-pct: 5% of 400 = 20 capped at maxDiscount 15
  // r-stack-fix: +10 stackable -> total loyaltyDiscount = 25 -> net = 375
  // base points = floor(375/10) = 37, VIP x2 = 74, bonus +5 = 79
  const res = evaluateLoyalty({
    rules,
    settings: DEFAULT_LOYALTY_SETTINGS,
    customer: { id: 'c1', groupIds: ['vip'], ordersCount: 5, totalSpent: 600, pointsBalance: 100 },
    sale: { subtotal: 400, source: 'pos', at: '2026-12-17T12:00:00Z' },
  });
  assert.equal(res.loyaltyDiscount, 25);
  assert.equal(res.netPayable, 375);
  assert.equal(res.pointsEarned, 79);
  assert.equal(res.errors.length, 0);

  // Redemption errors: below min, insufficient, above 50% cap, negative balance
  const low = evaluateLoyalty({ rules: [], customer: { id: 'c1', pointsBalance: 50 }, sale: { subtotal: 100 }, redeemPoints: 10 });
  assert.equal(low.errors[0].code, 'REDEEM_BELOW_MIN');

  const insuf = evaluateLoyalty({ rules: [], customer: { id: 'c1', pointsBalance: 30 }, sale: { subtotal: 200 }, redeemPoints: 40 });
  assert.equal(insuf.errors[0].code, 'INSUFFICIENT_POINTS');

  const cap = evaluateLoyalty({ rules: [], customer: { id: 'c1', pointsBalance: 200 }, sale: { subtotal: 100 }, redeemPoints: 120 });
  assert.equal(cap.errors[0].code, 'REDEEM_ABOVE_MAX');

  const neg = evaluateLoyalty({ rules: [], customer: { id: 'c1', pointsBalance: -5 }, sale: { subtotal: 100 }, redeemPoints: 20 });
  assert.equal(neg.errors[0].code, 'NEGATIVE_OR_ZERO_BALANCE');

  // Next reward hint: ordersCount=2 -> nextOrder=3 -> 2 orders left for min_orders 5
  const hint = evaluateLoyalty({
    rules: [rules[0]],
    customer: { id: 'c2', ordersCount: 2, totalSpent: 200, pointsBalance: 0 },
    sale: { subtotal: 100, source: 'pos', at: '2026-12-17T12:00:00Z' },
  });
  assert.equal(hint.nextReward?.ordersLeft, 2);
});
