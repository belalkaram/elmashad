import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from '../helpers/server.mjs';
import { startPgTestServer } from '../helpers/pg.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] Batch L Acceptance (§6): full loyalty scenario (Sara & Ahmed, rules A/B/C, redeem, void, H4 concurrency, offline L-Q8, rule versioning, ledger sum, feature disabled)`, async () => {
    const srv = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_PLATFORM_MODULES: JSON.stringify({ loyalty: true }),
      },
    });
    try {
      const admin = srv.createClient();
      const cashier = srv.createClient();
      assert.equal((await admin.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);
      await cashier.loginAs('cashier');

      const dev = await admin.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'B-L-POS' },
      });
      const code = dev.json.code;
      let seq = 0;
      const nextNum = () => `${code}-${String(++seq).padStart(6, '0')}`;

      const adminShiftId = crypto.randomUUID();
      assert.equal((await admin.request('/api/shifts/open', { method: 'POST', body: { id: adminShiftId, startBalance: 0 } })).status, 200);
      const cashierShiftId = crypto.randomUUID();
      assert.equal((await cashier.request('/api/shifts/open', { method: 'POST', body: { id: cashierShiftId, startBalance: 0 } })).status, 200);

      // Menu items: 100 EGP, 200 EGP, 300 EGP
      for (const [id, price] of [['m-100', 100], ['m-200', 200], ['m-300', 300]]) {
        assert.equal((await admin.request('/api/menu', {
          method: 'POST',
          body: { id, nameAr: `صنف ${price}`, nameEn: `Item ${price}`, basePrice: price, cost: 10, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
        })).status, 200);
      }

      // Customers: Sara & Ahmed
      assert.equal((await admin.request('/api/customers', {
        method: 'POST',
        body: { id: 'cust-sara', name: 'سارة', phone: '010-1234-5678', balance: 0 },
      })).status, 200);
      assert.equal((await admin.request('/api/customers', {
        method: 'POST',
        body: { id: 'cust-ahmed', name: 'أحمد', phone: '01098765432', balance: 0 },
      })).status, 200);

      // Loyalty settings (§6): 10 EGP = 1 pt, 1 pt = 0.50 EGP, minRedeem = 20, maxRedeemPct = 50%
      assert.equal((await admin.request('/api/loyalty/settings', {
        method: 'PUT',
        body: {
          earnRate: 10,
          pointValue: 0.5,
          minRedeem: 20,
          maxRedeemPct: 50,
          expireMonths: 12,
          earnSources: ['pos', 'table', 'split', 'gaming', 'qr'],
        },
      })).status, 200);

      // Rules A, B, C (§6)
      const ruleARes = await admin.request('/api/loyalty/rules', {
        method: 'POST',
        body: {
          id: 'rule-A',
          name: 'خصم 5% من الطلب الخامس',
          scopeType: 'all',
          scopeIds: [],
          conditionType: 'min_orders',
          conditionValue: 5,
          rewardType: 'percent',
          rewardValue: 5,
          stackable: false,
          priority: 10,
          active: true,
        },
      });
      assert.equal(ruleARes.status, 200);

      assert.equal((await admin.request('/api/loyalty/rules', {
        method: 'POST',
        body: {
          id: 'rule-B',
          name: 'خصم أحمد 10%',
          scopeType: 'customers',
          scopeIds: ['cust-ahmed'],
          conditionType: 'none',
          conditionValue: 0,
          rewardType: 'percent',
          rewardValue: 10,
          stackable: false,
          priority: 20,
          active: true,
        },
      })).status, 200);

      assert.equal((await admin.request('/api/loyalty/rules', {
        method: 'POST',
        body: {
          id: 'rule-C',
          name: 'كل طلب عاشر 20 جنيه',
          scopeType: 'all',
          scopeIds: [],
          conditionType: 'every_nth',
          conditionValue: 10,
          rewardType: 'fixed',
          rewardValue: 20,
          stackable: false,
          priority: 10,
          active: true,
        },
      })).status, 200);

      const buy = (client, shiftId, customerId, itemId, price, extra = {}) =>
        client.request('/api/sales', {
          method: 'POST',
          body: {
            id: crypto.randomUUID(),
            orderNumber: nextNum(),
            source: 'pos',
            orderType: 'takeaway',
            shiftId,
            customerId,
            lines: [{ menuItemId: itemId, quantity: 1, unitPriceShown: price }],
            payment: { method: 'cash', received: price },
            ...extra,
          },
        });

      // Step 1: Sara new -> 4 invoices x 100 -> no discount, points = 40, orders = 4
      for (let i = 0; i < 4; i++) {
        const r = await buy(admin, adminShiftId, 'cust-sara', 'm-100', 100);
        assert.equal(r.status, 200);
        assert.equal(r.json.loyaltyDiscount, 0);
        assert.equal(r.json.total, 100);
        assert.equal(r.json.pointsEarned, 10);
      }
      let saraPts = await admin.request('/api/customers/cust-sara/points');
      assert.equal(saraPts.status, 200);
      assert.equal(saraPts.json.pointsBalance, 40);
      assert.equal(saraPts.json.ordersCount, 4);

      // Step 2: 5th order 200 -> (A) 5% = 10 -> net 190, points +19 = 59
      const sara5 = await buy(admin, adminShiftId, 'cust-sara', 'm-200', 200);
      assert.equal(sara5.status, 200);
      assert.equal(sara5.json.loyaltyDiscount, 10);
      assert.equal(sara5.json.total, 190);
      assert.equal(sara5.json.pointsEarned, 19);
      saraPts = await admin.request('/api/customers/cust-sara/points');
      assert.equal(saraPts.json.pointsBalance, 59);
      assert.equal(saraPts.json.ordersCount, 5);

      // Step 3: 6th order 100, redeem 40 points -> (A) 5 -> 95 -> redeem 20 EGP -> net 75, points +7, balance 26
      const sara6 = await buy(admin, adminShiftId, 'cust-sara', 'm-100', 100, {
        loyalty: { redeemPoints: 40, rulesVersion: 1 },
      });
      assert.equal(sara6.status, 200);
      assert.equal(sara6.json.loyaltyDiscount, 5);
      assert.equal(sara6.json.pointsRedeemed, 40);
      assert.equal(sara6.json.pointsRedeemValue, 20);
      assert.equal(sara6.json.total, 75);
      assert.equal(sara6.json.pointsEarned, 7);
      saraPts = await admin.request('/api/customers/cust-sara/points');
      assert.equal(saraPts.json.pointsBalance, 26);

      // Step 4: Void 6th order -> balance 59, orders 5, totalSpent 590
      assert.equal((await admin.request(`/api/sales/${sara6.json.id}/void`, {
        method: 'POST',
        body: { reason: 'إلغاء تجربة', restock: false },
      })).status, 200);
      saraPts = await admin.request('/api/customers/cust-sara/points');
      assert.equal(saraPts.json.pointsBalance, 59);
      assert.equal(saraPts.json.ordersCount, 5);
      assert.equal(saraPts.json.totalSpent, 590);

      // Step 5: Ahmed 1st invoice 100 -> (B) 10 -> net 90, points 9
      const ahmed1 = await buy(admin, adminShiftId, 'cust-ahmed', 'm-100', 100);
      assert.equal(ahmed1.status, 200);
      assert.equal(ahmed1.json.loyaltyDiscount, 10);
      assert.equal(ahmed1.json.total, 90);
      assert.equal(ahmed1.json.pointsEarned, 9);

      // Step 6: Ahmed 100 with 10% manual cashier discount -> loyalty 10 -> 90 -> manual 9 -> net 81, points 8 (L-Q4 & L-Q5)
      const ahmed2 = await buy(cashier, cashierShiftId, 'cust-ahmed', 'm-100', 100, {
        discountType: 'percent',
        discountValue: 10,
        discountReason: 'خصم كاشير',
      });
      assert.equal(ahmed2.status, 200, `Ahmed cashier sale failed: ${ahmed2.status} ${ahmed2.text}`);
      assert.equal(ahmed2.json.loyaltyDiscount, 10);
      assert.equal(ahmed2.json.discount, 9);
      assert.equal(ahmed2.json.total, 81);
      assert.equal(ahmed2.json.pointsEarned, 8);

      // Step 7: Two devices simultaneously bill 100 for Sara redeeming 40 pts (balance 59) -> 1 succeeds (75, +7), 1 gets 422 -> balance 26, orders 6 (H4)
      const [c1, c2] = await Promise.all([
        buy(admin, adminShiftId, 'cust-sara', 'm-100', 100, { loyalty: { redeemPoints: 40 } }),
        buy(admin, adminShiftId, 'cust-sara', 'm-100', 100, { loyalty: { redeemPoints: 40 } }),
      ]);
      const statuses = [c1.status, c2.status].sort();
      assert.deepEqual(statuses, [200, 422], `Expected [200, 422] for concurrent redeem, got ${statuses}`);
      const okConc = c1.status === 200 ? c1 : c2;
      assert.equal(okConc.json.total, 75);
      assert.equal(okConc.json.pointsEarned, 7);
      saraPts = await admin.request('/api/customers/cust-sara/points');
      assert.equal(saraPts.json.pointsBalance, 26);
      assert.equal(saraPts.json.ordersCount, 6);

      // Step 8: Sara offline 7th order 100 -> both engine & server give 95, points 9, loyaltyMismatch = false
      const { evaluateLoyalty } = await import('../../core/loyalty/engine.mjs');
      const rulesList = (await admin.request('/api/loyalty/rules')).json;
      const settingsObj = (await admin.request('/api/loyalty/settings')).json;
      const browserEval = evaluateLoyalty({
        rules: rulesList,
        settings: settingsObj,
        customer: { id: 'cust-sara', groupIds: [], ordersCount: 6, totalSpent: 665, pointsBalance: 26 },
        sale: { subtotal: 100, source: 'pos', at: new Date().toISOString() },
        manualDiscount: 0,
        redeemPoints: 0,
      });
      assert.equal(browserEval.loyaltyDiscount, 5);
      assert.equal(browserEval.pointsEarned, 9);

      const offlineAt = new Date(Date.now() - 5 * 60_000).toISOString();
      const sara7 = await buy(admin, adminShiftId, 'cust-sara', 'm-100', 100, {
        createdAt: offlineAt,
        loyalty: { redeemPoints: 0, rulesVersion: 1, clientLoyaltyDiscount: 5 },
      });
      assert.equal(sara7.status, 200);
      assert.equal(sara7.json.total, 95);
      assert.equal(sara7.json.pointsEarned, 9);
      assert.equal(sara7.json.loyaltyMismatch, false);

      // Step 10: Sara 2 more orders of 100 (8th & 9th), then 10th order of 300 -> (A) 15 vs (C) 20 -> takes 20 -> net 280 (L-Q3)
      assert.equal((await buy(admin, adminShiftId, 'cust-sara', 'm-100', 100)).status, 200);
      assert.equal((await buy(admin, adminShiftId, 'cust-sara', 'm-100', 100)).status, 200);
      const sara10 = await buy(admin, adminShiftId, 'cust-sara', 'm-300', 300);
      assert.equal(sara10.status, 200);
      assert.equal(sara10.json.loyaltyDiscount, 20, '10th order 300 must pick best rule (C=20 over A=15)');
      assert.equal(sara10.json.total, 280);

      // Step 9: Edit (A) to 7% -> creates v2, old invoices still show 5% and v1
      const editA = await admin.request('/api/loyalty/rules/rule-A', {
        method: 'PUT',
        body: {
          name: 'خصم 7% من الطلب الخامس',
          scopeType: 'all',
          scopeIds: [],
          conditionType: 'min_orders',
          conditionValue: 5,
          rewardType: 'percent',
          rewardValue: 7,
          stackable: false,
          priority: 10,
          active: true,
        },
      });
      assert.equal(editA.status, 200);
      assert.equal(editA.json.version, 2);
      const allOrders = (await admin.request('/api/orders')).json;
      const oldSara5 = allOrders.find(o => o.id === sara5.json.id);
      assert.equal(oldSara5.loyaltyDiscount, 10);
      assert.equal(oldSara5.loyaltyApplied[0].version, 1);

      // Step 11: Redeem 10 points -> 422 (< minRedeem 20)
      const redeemTooLow = await buy(admin, adminShiftId, 'cust-sara', 'm-100', 100, {
        loyalty: { redeemPoints: 10 },
      });
      assert.equal(redeemTooLow.status, 422);

      // Ledger invariant: sum(loyalty_ledger.points) === points_balance for every customer
      for (const cid of ['cust-sara', 'cust-ahmed']) {
        const ptRes = await admin.request(`/api/customers/${cid}/points`);
        assert.equal(ptRes.status, 200);
        const ledgerSum = ptRes.json.entries.reduce((s, e) => s + Number(e.points || 0), 0);
        assert.equal(ledgerSum, ptRes.json.pointsBalance, `Ledger sum must equal pointsBalance for ${cid}`);
      }
    } finally {
      await srv.stop();
    }

    // Step 12: Loyalty feature disabled in super admin -> /api/loyalty/* returns 403, sales ignores loyalty
    const srvOff = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_PLATFORM_MODULES: JSON.stringify({ loyalty: false }),
      },
    });
    try {
      const admin = srvOff.createClient();
      assert.equal((await admin.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);
      assert.equal((await admin.request('/api/loyalty/rules')).status, 403);
      assert.equal((await admin.request('/api/loyalty/settings')).status, 403);

      const dev = await admin.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'OFF' } });
      const shId = crypto.randomUUID();
      assert.equal((await admin.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: { id: 'm-off', nameAr: 'شاي', nameEn: 'Tea', basePrice: 100, cost: 10, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await admin.request('/api/customers', {
        method: 'POST',
        body: { id: 'c-off', name: 'عميل', phone: '01000000001', balance: 0 },
      })).status, 200);
      const saleOff = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${dev.json.code}-000001`,
          source: 'pos', orderType: 'takeaway', shiftId: shId, customerId: 'c-off',
          lines: [{ menuItemId: 'm-off', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 100 },
          loyalty: { redeemPoints: 40, loyaltyDiscount: 50 },
        },
      });
      assert.equal(saleOff.status, 200);
      assert.equal(saleOff.json.total, 100);
      assert.equal(saleOff.json.loyaltyDiscount || 0, 0);
      assert.equal(saleOff.json.pointsEarned || 0, 0);
    } finally {
      await srvOff.stop();
    }
  });
}
