import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { buildSalePayloadFromOrder } from '../core/salePayload.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] B1-R1-1: buildSalePayloadFromOrder sends unit price (totalItemPrice) for qty 1, 2, 3, variant+addon, split, online & offline`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'R1-1-POS' },
      });
      assert.equal(dev.status, 200);
      const code = dev.json.code;

      const tea = {
        id: 'r1-tea',
        nameAr: 'شاي',
        nameEn: 'Tea',
        basePrice: 18,
        cost: 3,
        categoryId: 'cat-001',
        available: true,
        variants: [{ id: 'v-lg', nameAr: 'كبير', nameEn: 'Large', price: 25 }],
        addons: [{ id: 'a-mint', nameAr: 'نعناع', nameEn: 'Mint', price: 5 }],
        recipe: [],
      };
      assert.equal((await srv.request('/api/menu', { method: 'POST', body: tea })).status, 200);

      const shiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: shiftId, startBalance: 100 },
      })).status, 200);

      // qty 1 (18), qty 2 (36), qty 3 (54), variant+addon qty 2 ((25+5)*2 = 60)
      const cases = [
        { qty: 1, unitPrice: 18, expectedTotal: 18, variant: null, addons: [], source: 'pos', stale: false },
        { qty: 2, unitPrice: 18, expectedTotal: 36, variant: null, addons: [], source: 'pos', stale: false },
        { qty: 3, unitPrice: 18, expectedTotal: 54, variant: null, addons: [], source: 'pos', stale: true },
        { qty: 2, unitPrice: 30, expectedTotal: 60, variant: tea.variants[0], addons: tea.addons, source: 'split', stale: false },
      ];

      let seq = 1;
      for (const c of cases) {
        const id = crypto.randomUUID();
        const createdAt = c.stale ? new Date(Date.now() - 5 * 60_000).toISOString() : new Date().toISOString();
        const order = {
          id,
          orderNumber: `${code}-${String(seq++).padStart(6, '0')}`,
          createdAt,
          source: c.source,
          type: 'takeaway',
          paymentMethod: 'cash',
          amountReceived: c.expectedTotal,
          discount: 0,
          items: [{
            id: tea.id,
            nameAr: tea.nameAr,
            basePrice: tea.basePrice,
            quantity: c.qty,
            selectedVariant: c.variant || undefined,
            selectedAddons: c.addons,
            totalItemPrice: c.unitPrice,
          }],
        };

        const payload = buildSalePayloadFromOrder(order, shiftId);
        assert.equal(payload.lines[0].unitPriceShown, c.unitPrice);

        const res = await srv.request('/api/sales', { method: 'POST', body: payload });
        assert.equal(res.status, 200, `Expected 200 for qty=${c.qty}, got ${res.status}: ${res.text}`);
        assert.equal(res.json.total, c.expectedTotal);
      }
    } finally {
      await srv.stop();
    }
  });

  test(`[${driver.name}] B1-R1-2: totalItemPrice is single-unit price on server, orders, and sum(totalItemPrice * quantity) === subtotal`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const login = await srv.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      });
      assert.equal(login.status, 200);

      const dev = await srv.request('/api/devices/register', {
        method: 'POST',
        body: { deviceKey: crypto.randomUUID(), label: 'R1-2-POS' },
      });
      assert.equal(dev.status, 200);
      const code = dev.json.code;

      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r12-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);
      assert.equal((await srv.request('/api/menu', {
        method: 'POST',
        body: { id: 'r12-coffee', nameAr: 'قهوة', nameEn: 'Coffee', basePrice: 25, cost: 5, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const shiftId = crypto.randomUUID();
      assert.equal((await srv.request('/api/shifts/open', {
        method: 'POST',
        body: { id: shiftId, startBalance: 0 },
      })).status, 200);

      const orderId = crypto.randomUUID();
      const payload = buildSalePayloadFromOrder({
        id: orderId,
        orderNumber: `${code}-000001`,
        type: 'takeaway',
        paymentMethod: 'cash',
        amountReceived: 111,
        items: [
          { id: 'r12-tea', nameAr: 'شاي', basePrice: 18, quantity: 2, totalItemPrice: 18 },
          { id: 'r12-coffee', nameAr: 'قهوة', basePrice: 25, quantity: 3, totalItemPrice: 25 },
        ],
      }, shiftId);

      const saleRes = await srv.request('/api/sales', { method: 'POST', body: payload });
      assert.equal(saleRes.status, 200);
      assert.equal(saleRes.json.subtotal, 111);

      const teaLine = saleRes.json.items.find(i => i.menuItemId === 'r12-tea');
      const coffeeLine = saleRes.json.items.find(i => i.menuItemId === 'r12-coffee');
      assert.equal(teaLine.totalItemPrice, 18);
      assert.equal(teaLine.lineTotal, 36);
      assert.equal(coffeeLine.totalItemPrice, 25);
      assert.equal(coffeeLine.lineTotal, 75);

      const ordersRes = await srv.request('/api/orders');
      assert.equal(ordersRes.status, 200);
      const fetched = ordersRes.json.find(o => o.id === orderId);
      const sumFromUnitPrice = fetched.items.reduce((s, it) => s + it.totalItemPrice * it.quantity, 0);
      assert.equal(sumFromUnitPrice, fetched.subtotal);
      assert.equal(fetched.items.find(i => i.menuItemId === 'r12-tea').totalItemPrice, 18);
    } finally {
      await srv.stop();
    }
  });
}
