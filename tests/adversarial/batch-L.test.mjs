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
  test(`[${driver.name}] S13 Adversarial Batch L: client loyaltyDiscount ignored, negative/offline redeem rejected, mismatch flagged, cashier 403 on admin loyalty routes`, async () => {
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

      const dev = await admin.request('/api/devices/register', { method: 'POST', body: { deviceKey: crypto.randomUUID(), label: 'ADV-L' } });
      const code = dev.json.code;
      const shId = crypto.randomUUID();
      assert.equal((await admin.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);

      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: { id: 'adv-l-item', nameAr: 'كابتشينو', nameEn: 'Capp', basePrice: 100, cost: 10, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await admin.request('/api/customers', {
        method: 'POST',
        body: { id: 'adv-l-cust', name: 'عميل عدائي', phone: '01055554444', balance: 0 },
      })).status, 200);

      // Give 50 opening points as admin
      const adjOk = await admin.request('/api/customers/adv-l-cust/points/adjust', {
        method: 'POST',
        body: { points: 50, reason: 'نقاط افتتاحية', type: 'opening' },
      });
      assert.equal(adjOk.status, 200);
      assert.equal(adjOk.json.balanceAfter, 50);

      // 1) Cashier forbidden on all admin loyalty mutations & report
      assert.equal((await cashier.request('/api/loyalty/settings', { method: 'PUT', body: { earnRate: 1 } })).status, 403);
      assert.equal((await cashier.request('/api/loyalty/rules', {
        method: 'POST',
        body: { name: 'Hack', rewardType: 'percent', rewardValue: 99 },
      })).status, 403);
      assert.equal((await cashier.request('/api/customers/adv-l-cust/points/adjust', {
        method: 'POST',
        body: { points: 1000, reason: 'hack' },
      })).status, 403);
      assert.equal((await cashier.request('/api/loyalty/report')).status, 403);

      // 2) Client sends fake loyaltyDiscount=90 on online sale -> server MUST ignore it (S1)
      const spoofSale = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000001`,
          source: 'pos', orderType: 'takeaway', shiftId: shId, customerId: 'adv-l-cust',
          lines: [{ menuItemId: 'adv-l-item', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 100 },
          loyaltyDiscount: 90,
          loyalty: { loyaltyDiscount: 90, redeemPoints: 0 },
        },
      });
      assert.equal(spoofSale.status, 200);
      assert.equal(spoofSale.json.loyaltyDiscount, 0, 'Client-supplied loyaltyDiscount must be ignored');
      assert.equal(spoofSale.json.total, 100);

      // 3) Negative redeemPoints -> 422
      const negRedeem = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000002`,
          source: 'pos', orderType: 'takeaway', shiftId: shId, customerId: 'adv-l-cust',
          lines: [{ menuItemId: 'adv-l-item', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 100 },
          loyalty: { redeemPoints: -20 },
        },
      });
      assert.equal(negRedeem.status, 422);

      // 4) Offline points redemption -> 422 (L-Q8: online only)
      const offlineRedeem = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000003`,
          createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          source: 'pos', orderType: 'takeaway', shiftId: shId, customerId: 'adv-l-cust',
          lines: [{ menuItemId: 'adv-l-item', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 90 },
          loyalty: { redeemPoints: 20 },
        },
      });
      assert.equal(offlineRedeem.status, 422);

      // 5) Offline loyalty discount mismatch -> records actual paid discount and flags loyaltyMismatch=true (L-Q8)
      const offlineMismatch = await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000004`,
          createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          source: 'pos', orderType: 'takeaway', shiftId: shId, customerId: 'adv-l-cust',
          lines: [{ menuItemId: 'adv-l-item', quantity: 1, unitPriceShown: 100 }],
          payment: { method: 'cash', received: 85 },
          loyalty: { redeemPoints: 0, rulesVersion: 1, clientLoyaltyDiscount: 15 },
        },
      });
      assert.equal(offlineMismatch.status, 200);
      assert.equal(offlineMismatch.json.loyaltyMismatch, true);
      assert.equal(offlineMismatch.json.loyaltyDiscount, 15);
      assert.equal(offlineMismatch.json.total, 85);

      // 6) Report shows mismatchCount >= 1 and accurate liability
      const rep = await admin.request('/api/loyalty/report');
      assert.equal(rep.status, 200);
      assert.ok(rep.json.mismatchCount >= 1);
      assert.ok(rep.json.totalOutstandingPoints > 0);
    } finally {
      await srv.stop();
    }
  });
}
