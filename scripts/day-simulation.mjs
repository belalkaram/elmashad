import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from '../tests/helpers/server.mjs';
import { sendToTable, tabLines, tabSignature } from '../core/tableTabs.mjs';
import { buildSalePayloadFromOrder } from '../core/salePayload.mjs';

async function runFullDay() {
  const srv = await startTestServer({
    env: {
      TEST_ADMIN_PASSWORD: 'DaySimAdmin!123',
      TEST_PLATFORM_MODULES: JSON.stringify({
        purchases: true,
        inventory: true,
        suppliers: true,
        kitchen: true,
        playstation: true,
        tables: true,
        loyalty: true,
      }),
    },
  });

  try {
    const admin = srv.createClient();
    const cashier = srv.createClient();
    assert.equal((await admin.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'DaySimAdmin!123' },
    })).status, 200);
    await cashier.loginAs('cashier');

    const dev = await admin.request('/api/devices/register', {
      method: 'POST',
      body: { deviceKey: crypto.randomUUID(), label: 'DAY-SIM' },
    });
    const code = dev.json.code;
    let seq = 0;
    const nextNum = () => `${code}-${String(++seq).padStart(6, '0')}`;

    // Setup inventory (1000g coffee @ 0.50/g), menu (Coffee 50 EGP using 18g, Tea 20 EGP no recipe), customer, supplier, 5 tables, PS device
    assert.equal((await admin.request('/api/inventory', {
      method: 'POST',
      body: { id: 'day-coffee-beans', nameAr: 'بن', nameEn: 'Beans', unit: 'g', costPerUnit: 0.5, minLevel: 100, warehouseQuantities: { 'wh-001': 1000 } },
    })).status, 200);
    assert.equal((await admin.request('/api/menu', {
      method: 'POST',
      body: {
        id: 'day-coffee', nameAr: 'قهوة', nameEn: 'Coffee', basePrice: 50, cost: 9,
        categoryId: 'cat-001', available: true, variants: [], addons: [],
        recipe: [{ inventoryItemId: 'day-coffee-beans', quantity: 18 }],
      },
    })).status, 200);
    assert.equal((await admin.request('/api/menu', {
      method: 'POST',
      body: { id: 'day-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
    })).status, 200);
    assert.equal((await admin.request('/api/customers', {
      method: 'POST',
      body: { id: 'day-cust', name: 'عميل اليوم', phone: '01010101010', balance: 0 },
    })).status, 200);
    assert.equal((await admin.request('/api/suppliers', {
      method: 'POST',
      body: { id: 'day-sup', name: 'مورد اليوم', phone: '01020202020', balance: 0 },
    })).status, 200);

    // 5 tables
    for (let i = 1; i <= 5; i++) {
      assert.equal((await admin.request('/api/tables', {
        method: 'POST',
        body: { id: `day-t-${i}`, name: `T-D${i}`, capacity: 4, status: 'available', tab: null },
      })).status, 200);
    }

    // PlayStation device
    assert.equal((await admin.request('/api/gaming/devices', {
      method: 'POST',
      body: { id: 'day-ps1', name: 'PS1', type: 'playstation', hourlyRate: 60, status: 'available' },
    })).status, 200);

    // Loyalty rule: 10% for day-cust? No, keep simple: 10 EGP = 1 point, no auto-discount so math is crystal clear
    assert.equal((await admin.request('/api/loyalty/settings', {
      method: 'PUT',
      body: { earnRate: 10, pointValue: 0.5, minRedeem: 20, maxRedeemPct: 50, expireMonths: 12, earnSources: ['pos', 'table', 'split', 'gaming', 'qr'] },
    })).status, 200);

    const baselineSummary = (await admin.request('/api/reports/summary')).json;
    const baseOrders = Number(baselineSummary.orderCount || 0);
    const baseNetSales = Number(baselineSummary.netSales || 0);

    // Open 2 shifts
    const adminShiftId = crypto.randomUUID();
    const cashierShiftId = crypto.randomUUID();
    assert.equal((await admin.request('/api/shifts/open', { method: 'POST', body: { id: adminShiftId, startBalance: 200 } })).status, 200);
    assert.equal((await cashier.request('/api/shifts/open', { method: 'POST', body: { id: cashierShiftId, startBalance: 100 } })).status, 200);

    // 1) 15 cash takeaway coffee orders by cashier (15 * 50 = 750 cash, 15 * 18g = 270g beans)
    for (let i = 0; i < 15; i++) {
      assert.equal((await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: nextNum(), source: 'pos', orderType: 'takeaway', shiftId: cashierShiftId,
          lines: [{ menuItemId: 'day-coffee', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'cash', received: 50 },
        },
      })).status, 200);
    }

    // 2) 5 InstaPay tea orders by cashier (5 * 20 = 100 instapay)
    for (let i = 0; i < 5; i++) {
      assert.equal((await cashier.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: nextNum(), source: 'pos', orderType: 'takeaway', shiftId: cashierShiftId,
          lines: [{ menuItemId: 'day-tea', quantity: 1, unitPriceShown: 20 }],
          payment: { method: 'instapay', received: 20 },
        },
      })).status, 200);
    }

    // 3) 4 Credit coffee orders to day-cust by admin (4 * 50 = 200 credit, +20 loyalty points, 4 * 18g = 72g beans)
    for (let i = 0; i < 4; i++) {
      assert.equal((await admin.request('/api/sales', {
        method: 'POST',
        body: {
          id: crypto.randomUUID(), orderNumber: nextNum(), source: 'pos', orderType: 'takeaway', shiftId: adminShiftId, customerId: 'day-cust',
          lines: [{ menuItemId: 'day-coffee', quantity: 1, unitPriceShown: 50 }],
          payment: { method: 'credit' },
        },
      })).status, 200);
    }

    // 4) Table 1 -> Transfer to Table 2 -> Pay full (2 teas = 40 cash, admin shift)
    const tea2 = { id: 'day-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, quantity: 2, selectedAddons: [], notes: '', totalItemPrice: 20 };
    const t1 = sendToTable({ id: 'day-t-1', name: 'T-D1', capacity: 4, status: 'available' }, [tea2], new Date().toISOString(), 'b-d1').value;
    assert.equal((await admin.request('/api/tables/day-t-1', { method: 'PUT', body: t1 })).status, 200);
    const trRes = await admin.request('/api/tables/transfer', { method: 'POST', body: { fromId: 'day-t-1', toId: 'day-t-2', mode: 'transfer' } });
    assert.equal(trRes.status, 200);
    const t2Srv = trRes.json.to;
    assert.equal((await admin.request('/api/sales', {
      method: 'POST',
      body: buildSalePayloadFromOrder({
        id: crypto.randomUUID(), orderNumber: nextNum(), source: 'table', type: 'dine-in',
        tableId: 'day-t-2', tableName: 'T-D2', tableSignature: tabSignature(t2Srv),
        paymentMethod: 'cash', amountReceived: 40, items: tabLines(t2Srv),
      }, adminShiftId),
    })).status, 200);

    // 5) Table 3 + Table 4 Merge -> Split pay 1 tea (20 cash) + pay remaining 1 tea (20 cash) -> 2 invoices
    const tea1 = { id: 'day-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 20, quantity: 1, selectedAddons: [], notes: '', totalItemPrice: 20 };
    assert.equal((await admin.request('/api/tables/day-t-3', { method: 'PUT', body: sendToTable({ id: 'day-t-3', name: 'T-D3', capacity: 4, status: 'available' }, [tea1], new Date().toISOString(), 'b-d3').value })).status, 200);
    assert.equal((await admin.request('/api/tables/day-t-4', { method: 'PUT', body: sendToTable({ id: 'day-t-4', name: 'T-D4', capacity: 4, status: 'available' }, [tea1], new Date().toISOString(), 'b-d4').value })).status, 200);
    const mergeRes = await admin.request('/api/tables/transfer', { method: 'POST', body: { fromId: 'day-t-4', toId: 'day-t-3', mode: 'merge' } });
    assert.equal(mergeRes.status, 200);
    const t3Merged = mergeRes.json.to;
    const t3Line0 = t3Merged.tab.batches[0].lines[0];
    assert.equal((await admin.request('/api/sales', {
      method: 'POST',
      body: buildSalePayloadFromOrder({
        id: crypto.randomUUID(), orderNumber: nextNum(), source: 'split', type: 'dine-in',
        tableId: 'day-t-3', tableName: 'T-D3', tableSignature: tabSignature(t3Merged), tableSplit: true,
        paymentMethod: 'cash', amountReceived: 20, items: [t3Line0],
      }, adminShiftId),
    })).status, 200);
    const t3After = (await admin.request('/api/tables')).json.find(t => t.id === 'day-t-3');
    assert.equal((await admin.request('/api/sales', {
      method: 'POST',
      body: buildSalePayloadFromOrder({
        id: crypto.randomUUID(), orderNumber: nextNum(), source: 'table', type: 'dine-in',
        tableId: 'day-t-3', tableName: 'T-D3', tableSignature: tabSignature(t3After),
        paymentMethod: 'cash', amountReceived: 20, items: tabLines(t3After),
      }, adminShiftId),
    })).status, 200);

    // 6) QR order on Table 5 (public endpoint) + checkout (1 tea = 20 cash) -> invoice #28
    const qrRes = await srv.createClient().request('/api/public/orders', {
      method: 'POST',
      body: { tableNumber: 'T-D5', sessionToken: 'day-qr-1', items: [{ menuItemId: 'day-tea', quantity: 1 }] },
    });
    assert.equal(qrRes.status, 201);
    assert.equal((await admin.request('/api/sales', {
      method: 'POST',
      body: {
        id: crypto.randomUUID(), orderNumber: nextNum(), source: 'pos', orderType: 'dine-in', shiftId: adminShiftId,
        lines: [{ menuItemId: 'day-tea', quantity: 1, unitPriceShown: 20 }],
        payment: { method: 'cash', received: 20 },
      },
    })).status, 200);

    // 7) PlayStation 1-hour session (60 EGP) + 1 Tea (20 EGP) = 80 cash -> invoice #29
    const psStart = new Date(Date.now() - 60 * 60_000).toISOString();
    const psEnd = new Date(new Date(psStart).getTime() + 60 * 60_000).toISOString();
    assert.equal((await admin.request('/api/gaming/sessions', {
      method: 'POST',
      body: { id: 'day-gs-1', deviceId: 'day-ps1', deviceName: 'PS1', deviceType: 'playstation', hourlyRate: 60, startTime: psStart, status: 'active' },
    })).status, 200);
    assert.equal((await admin.request('/api/gaming/sessions/day-gs-1/tab', {
      method: 'PUT',
      body: { lines: [{ menuItemId: 'day-tea', quantity: 1 }] },
    })).status, 200);
    assert.equal((await admin.request('/api/sales', {
      method: 'POST',
      body: {
        id: crypto.randomUUID(), orderNumber: nextNum(), source: 'gaming', orderType: 'gaming', shiftId: adminShiftId,
        gamingSessionId: 'day-gs-1', endTime: psEnd,
        payment: { method: 'cash', received: 80 },
      },
    })).status, 200);

    // 8) Invoice #30: Cash coffee 50 (admin shift) -> THEN VOID with restock!
    const voidId = crypto.randomUUID();
    assert.equal((await admin.request('/api/sales', {
      method: 'POST',
      body: {
        id: voidId, orderNumber: nextNum(), source: 'pos', orderType: 'takeaway', shiftId: adminShiftId,
        lines: [{ menuItemId: 'day-coffee', quantity: 1, unitPriceShown: 50 }],
        payment: { method: 'cash', received: 50 },
      },
    })).status, 200);
    assert.equal((await admin.request(`/api/sales/${voidId}/void`, {
      method: 'POST',
      body: { reason: 'محاكاة إلغاء', restock: true },
    })).status, 200);

    // 9) Customer collection 80 cash (admin shift), Drawer expense 30 (admin shift), Credit purchase 500g @ 0.80 = 400
    assert.equal((await admin.request('/api/customers/day-cust/collect', {
      method: 'POST',
      body: { amount: 80, paymentMethod: 'cash', shiftId: adminShiftId, note: 'تحصيل يومي' },
    })).status, 200);
    assert.equal((await admin.request('/api/cash/expense', {
      method: 'POST',
      body: { shiftId: adminShiftId, amount: 30, note: 'مصاريف يومية' },
    })).status, 200);
    assert.equal((await admin.request('/api/purchases', {
      method: 'POST',
      body: {
        id: crypto.randomUUID(), invoiceNumber: 'PUR-DAY-1', supplierId: 'day-sup',
        date: new Date().toISOString().slice(0, 10), paymentMethod: 'credit', warehouseId: 'wh-001',
        items: [{ inventoryItemId: 'day-coffee-beans', quantity: 500, unitCost: 0.8 }],
      },
    })).status, 200);

    // 10) Stock count: 1000 - 270 - 72 - 18 + 18 + 500 = 1158g -> adjust to 1150g (-8g)
    assert.equal((await admin.request('/api/stock/count', {
      method: 'POST',
      body: { warehouseId: 'wh-001', reason: 'جرد آخر اليوم', items: [{ itemId: 'day-coffee-beans', actualQuantity: 1150 }] },
    })).status, 200);

    // 11) Close both shifts blindly
    const closeAdmin = await admin.request(`/api/shifts/${adminShiftId}/close`, { method: 'POST', body: { actualBalance: 430 } });
    const closeCashier = await cashier.request(`/api/shifts/${cashierShiftId}/close`, { method: 'POST', body: { actualBalance: 850 } });
    assert.equal(closeAdmin.status, 200);
    assert.equal(closeCashier.status, 200);

    // Fetch actual final numbers from server
    const [summary, invRes, custRes, supRes, ptsRes] = await Promise.all([
      admin.request('/api/reports/summary'),
      admin.request('/api/inventory'),
      admin.request('/api/customers'),
      admin.request('/api/suppliers'),
      admin.request('/api/customers/day-cust/points'),
    ]);

    const actualBeans = invRes.json.find(i => i.id === 'day-coffee-beans')?.warehouseQuantities?.['wh-001'];
    const actualCustBal = custRes.json.find(c => c.id === 'day-cust')?.balance;
    const actualSupBal = supRes.json.find(s => s.id === 'day-sup')?.balance;
    const ledgerSum = ptsRes.json.entries.reduce((s, e) => s + Number(e.points || 0), 0);

    // Expected:
    // Completed invoices: 29 (30 created - 1 voided)
    // Net Sales: 750 + 100 + 200 + 40 + 20 + 20 + 20 + 80 = 1230
    // Admin shift expected drawer: 200 (start) + 40 + 20 + 20 + 20 + 80 + 50 - 50 (void) + 80 (collect) - 30 (expense) = 430
    // Cashier shift expected drawer: 100 (start) + 750 = 850
    // Customer balance: 200 - 80 = 120
    // Supplier balance: 400
    // Beans stock: 1150g
    // Loyalty points: 20 (and ledger sum = 20)
    const checks = [
      ['Completed Invoices (of 30)', 29, summary.json.orderCount - baseOrders],
      ['Voided Invoices', 1, summary.json.voidCount],
      ['Net Sales (EGP)', 1230, Math.round((summary.json.netSales - baseNetSales) * 100) / 100],
      ['Admin Shift Expected Drawer', 430, closeAdmin.json.expectedBalance],
      ['Cashier Shift Expected Drawer', 850, closeCashier.json.expectedBalance],
      ['Customer Balance (EGP)', 120, actualCustBal],
      ['Supplier Balance (EGP)', 400, actualSupBal],
      ['Coffee Beans Stock (g)', 1150, actualBeans],
      ['Loyalty Points Balance', 20, ptsRes.json.pointsBalance],
      ['Loyalty Ledger Sum', 20, ledgerSum],
    ];

    console.log('\n=== M4D CAFE — Full Day Simulation (npm run day) ===');
    console.log('| Metric | Expected | Actual | Match |');
    console.log('|---|---:|---:|:---:|');
    let failed = 0;
    for (const [label, expected, actual] of checks) {
      const ok = expected === actual;
      if (!ok) failed += 1;
      console.log(`| ${label} | ${expected} | ${actual} | ${ok ? 'OK' : 'FAIL'} |`);
    }
    if (failed > 0) {
      throw new Error(`Full day simulation failed ${failed} checks`);
    }
    console.log('\nFull day simulation completed: all 10 financial, inventory, shift, and loyalty checks matched exactly.\n');
  } finally {
    await srv.stop();
  }
}

runFullDay().catch(err => {
  console.error(err);
  process.exit(1);
});
