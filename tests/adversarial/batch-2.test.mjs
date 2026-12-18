import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from '../helpers/server.mjs';
import { startPgTestServer } from '../helpers/pg.mjs';
import { sendToTable } from '../../features/pos/tableTabs.ts';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] S13 Adversarial Batch 2: tampered prices/quantities, foreign IDs, wrong roles, and disabled features`, async () => {
    const srv = await driver.start({
      env: {
        TEST_ADMIN_PASSWORD: 'TestAdmin!123',
        TEST_PLATFORM_MODULES: JSON.stringify({
          kitchen: false,
          playstation: true,
          tables: true,
        }),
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
        body: { deviceKey: crypto.randomUUID(), label: 'ADV-B2' },
      });
      const code = dev.json.code;
      const shId = crypto.randomUUID();
      assert.equal((await cashier.request('/api/shifts/open', { method: 'POST', body: { id: shId, startBalance: 0 } })).status, 200);

      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: { id: 'adv-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 50, cost: 5, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      // 1) Disabled kitchen module -> PUT /api/orders/:id/kitchen-status must be rejected (403)
      const saleOk = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000001`,
          source: 'pos', orderType: 'takeaway', shiftId: shId,
          lines: [{ menuItemId: 'adv-tea', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'cash', received: 50 },
        },
      });
      assert.equal(saleOk.status, 200);
      const ksBlocked = await cashier.request(`/api/orders/${saleOk.json.id}/kitchen-status`, {
        method: 'PUT',
        body: { kitchenStatus: 'preparing' },
      });
      assert.equal(ksBlocked.status, 403, 'Disabled kitchen module must block kitchen-status updates');

      // 2) Negative/zero quantity on table tab or gaming tab -> 422
      const badTable = await admin.request('/api/tables', {
        method: 'POST',
        body: {
          id: 't-adv-1', name: 'T-ADV', capacity: 4, status: 'occupied',
          tab: { openedAt: new Date().toISOString(), batches: [{ id: 'b1', lines: [{ id: 'adv-tea', quantity: -5, totalItemPrice: 1 }] }] },
        },
      });
      assert.equal(badTable.status, 422);

      // 3) Cashier trying admin-only Batch 2 routes -> 403
      assert.equal((await cashier.request('/api/reports/summary')).status, 403);
      assert.equal((await cashier.request('/api/reports/profit')).status, 403);
      assert.equal((await cashier.request('/api/tables/t-adv-1/void-line', { method: 'POST', body: { lineId: 'x', reason: 'r' } })).status, 403);

      // 4) Non-existent table/session IDs -> 404/422
      assert.equal((await admin.request('/api/tables/does-not-exist/void-line', { method: 'POST', body: { lineId: 'x', reason: 'r' } })).status, 404);
      assert.equal((await admin.request('/api/gaming/sessions/does-not-exist/tab', { method: 'PUT', body: { lines: [{ menuItemId: 'adv-tea', quantity: 1 }] } })).status, 404);

      // 5) Transfer to same table -> 422
      const sameTransfer = await admin.request('/api/tables/transfer', { method: 'POST', body: { fromId: 't-1', toId: 't-1' } });
      assert.equal(sameTransfer.status, 422);

      // 6) Cashier sending >10% fixed discount -> 403
      const overDisc = await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: `${code}-000002`,
          source: 'pos', orderType: 'takeaway', shiftId: shId,
          discount: 10, // 20% of 50 -> exceeds 10% limit
          lines: [{ menuItemId: 'adv-tea', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'cash', received: 40 },
        },
      });
      assert.equal(overDisc.status, 403);

      // 7) Super-admin capability off: cap:tables.void_line disabled in core/modules.mjs
      const { isWriteAllowed, effectiveFeatures } = await import('../../core/modules.mjs');
      const noVoidLine = effectiveFeatures({ overrides: { 'cap:tables.void_line': false } });
      assert.equal(isWriteAllowed(noVoidLine, 'POST', '/tables/t-1/void-line', {}), false);
      const noDisc = effectiveFeatures({ overrides: { 'cap:pos.discount': false } });
      assert.equal(isWriteAllowed(noDisc, 'POST', '/sales', { discount: 5 }), false);
      assert.equal(isWriteAllowed(noDisc, 'POST', '/sales', { discount: 0 }), true);
    } finally {
      await srv.stop();
    }
  });
}
