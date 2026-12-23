import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import webpush from 'web-push';
import { startTestServer } from './helpers/server.mjs';
import { compileRole } from '../core/permissions.mjs';
import { NOTIFICATION_TYPES, isQuietNow, modeOf, sanitizePrefs, featureOf, typesForPermissions } from '../core/notifications.mjs';

const ece = createRequire(import.meta.url)('http_ece');
const uuid = () => crypto.randomUUID();

test('Notification rules: audience by permission, preferences, quiet hours', () => {
  const ids = role => typesForPermissions(compileRole(role)).map(t => t.id);
  assert.equal(ids('admin').length, NOTIFICATION_TYPES.length);
  assert.deepEqual(ids('cashier'), ['qr_order'], 'own-records scope does not open the managers notifications');
  assert.deepEqual(ids('chef'), ['stock_low', 'stock_count', 'stock_transfer']);
  assert.ok(ids('accountant').includes('shift_variance') && !ids('accountant').includes('qr_order'));

  for (const t of NOTIFICATION_TYPES) assert.match(featureOf(t), /^(page|cap):/, t.id);

  const saleNew = NOTIFICATION_TYPES.find(t => t.id === 'sale_new');
  assert.equal(modeOf({}, saleNew), 'off');
  const clean = sanitizePrefs({ modes: { sale_new: 'push', stock_low: 'loud', nope: 'off' }, quiet: { from: '23:00', to: '25:00' } });
  assert.deepEqual(clean, { modes: { sale_new: 'push' }, quiet: null, ownDevice: true });
  assert.equal(sanitizePrefs({ ownDevice: false }).ownDevice, false);
  assert.deepEqual(NOTIFICATION_TYPES.filter(t => t.mode !== 'push').map(t => t.id), ['sale_new'], 'everything but ordinary sales reaches the phone by default');

  const at = iso => new Date(iso);
  const night = { quiet: { from: '23:00', to: '08:00' } };
  assert.equal(isQuietNow(night, at('2026-01-15T22:00:00Z')), true, '00:00 in Cairo');
  assert.equal(isQuietNow(night, at('2026-01-15T06:00:00Z')), false, '08:00 in Cairo');
  assert.equal(isQuietNow({ quiet: { from: '13:00', to: '15:00' } }, at('2026-01-15T12:00:00Z')), true, '14:00 in Cairo');
  assert.equal(isQuietNow({ quiet: null }), false);
});

async function startPhone() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const messages = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      messages.push(JSON.parse(ece.decrypt(Buffer.concat(chunks), { version: 'aes128gcm', privateKey: ecdh, authSecret: auth.toString('base64url') })));
      res.writeHead(201).end();
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return {
    messages,
    subscription: {
      endpoint: `http://127.0.0.1:${srv.address().port}/phone`,
      keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
      deviceName: 'phone',
    },
    async waitFor(count) {
      for (let i = 0; i < 100 && messages.length < count; i++) await new Promise(r => setTimeout(r, 50));
      await new Promise(r => setTimeout(r, 150)); // anything extra would have arrived by now
      return messages.map(m => m.url + ' ' + m.title);
    },
    async settle() {
      for (let n = -1; n !== messages.length;) { n = messages.length; await new Promise(r => setTimeout(r, 500)); }
    },
    stop: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }),
  };
}

for (const [mode, extraEnv] of [['SQLite', {}], ['PostgreSQL (PGlite)', { PGLITE_DATA_DIR: 'memory://' }]]) {
  test(`Notifications on ${mode}: every event reaches the right people once`, async () => {
    const vapid = webpush.generateVAPIDKeys();
    const phone = await startPhone();
    const srv = await startTestServer({
      timeoutMs: 40000,
      env: { ...extraEnv, TEST_PLATFORM_MODULES: JSON.stringify({ purchases: true, suppliers: true, inventory: true, treasury: true }), VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'https://example.com' },
    });
    try {
      const admin = srv.createClient();
      const owner = srv.createClient(); // same account, on the owner's phone
      await admin.loginAs('admin');
      await owner.loginAs('admin');
      const call = async (client, path, body, method = 'POST') => {
        const res = await client.request(path, { method, body });
        assert.ok(res.status < 300, `${method} ${path}: ${res.status} ${JSON.stringify(res.json)}`);
        return res.json;
      };
      const list = async client => (await client.request('/api/notifications')).json;
      const kinds = async client => (await list(client)).map(n => n.kind).sort();
      await call(owner, '/api/push/subscribe', phone.subscription);

      await call(admin, '/api/employees', { id: 'emp-n', nameAr: 'كاشير', nameEn: 'Cashier', role: 'cashier', username: 'ntf_cashier', password: 'UserPass!123', status: 'active' });
      const cashier = srv.createClient();
      assert.equal((await cashier.login('ntf_cashier', 'UserPass!123')).status, 200);

      const { deviceCode, code = deviceCode } = await call(admin, '/api/devices/register', { deviceKey: uuid(), name: 'main' });
      await call(admin, '/api/warehouses', { id: 'n-w1', name: 'الرئيسي' });
      await call(admin, '/api/warehouses', { id: 'n-w2', name: 'الفرع' });
      const settings = (await admin.request('/api/settings')).json;
      await call(admin, '/api/settings', { ...settings, salesWarehouseId: 'n-w1' });
      await call(admin, '/api/inventory', { id: 'n-milk', nameAr: 'لبن', nameEn: 'Milk', unit: 'l', minLevel: 5, costPerUnit: 10, warehouseQuantities: { 'n-w1': 8 } });
      await call(admin, '/api/menu', {
        id: 'n-latte', nameAr: 'لاتيه', nameEn: 'Latte', basePrice: 100, categoryId: 'cat-001', available: true,
        variants: [], addons: [], recipe: [{ inventoryItemId: 'n-milk', quantity: 2 }],
      });
      await call(admin, '/api/customers', { id: 'n-cust', name: 'أحمد', phone: '0100', balance: 0 });
      assert.deepEqual(await kinds(admin), []);

      // Shift + sales
      await call(admin, '/api/notifications/prefs', { modes: { sale_credit: 'list' } }, 'PUT');
      const shiftId = `n-sh-${uuid()}`;
      await call(admin, '/api/shifts/open', { id: shiftId, startBalance: 100 });
      let number = 0;
      const sale = (over = {}) => {
        number += 1;
        return {
          id: uuid(), orderNumber: `${code}-${String(number).padStart(6, '0')}`, source: 'pos', orderType: 'takeaway', shiftId,
          lines: [{ menuItemId: 'n-latte', quantity: 1, unitPriceShown: 100 }], payment: { method: 'cash', received: 1000 }, ...over,
        };
      };
      const first = sale(); // 8 -> 6, still above the minimum
      await call(admin, '/api/sales', first);
      assert.deepEqual(await kinds(admin), ['shift_open'], 'an ordinary sale is silent by default');

      const second = sale({ payment: { method: 'credit' }, customerId: 'n-cust' }); // 6 -> 4: crosses the minimum
      await call(admin, '/api/sales', second);
      await call(admin, '/api/sales', second); // the same request again
      assert.deepEqual(await kinds(admin), ['sale_credit', 'shift_open', 'stock_low']);
      await call(admin, '/api/sales', sale()); // 4 -> 2: already known to be low
      assert.equal((await kinds(admin)).filter(k => k === 'stock_low').length, 1, 'announced when crossing, not on every sale');
      await call(admin, '/api/sales', sale({ discount: 20, discountReason: 'ضيافة' })); // 2 -> 0: ran out
      const afterOut = await list(admin);
      assert.equal(afterOut.filter(n => n.kind === 'stock_low').length, 2);
      assert.equal(afterOut.find(n => n.kind === 'stock_low').type, 'error');
      assert.match(afterOut.find(n => n.kind === 'stock_low').messageAr, /لبن: خلص/);
      assert.match(afterOut.find(n => n.kind === 'sale_discount').messageAr, /ضيافة/);
      assert.deepEqual(await phone.waitFor(4).then(m => m.map(x => x.split(' ')[0]).sort()),
        ['/#/inventory/shortage', '/#/inventory/shortage', '/#/invoices/sales', '/#/pos/shifts'], 'only the "push" types go to the phone, once each');

      // Everything else that can happen
      await call(admin, `/api/sales/${first.id}/payment-method`, { paymentMethod: 'instapay' });
      await call(admin, `/api/sales/${first.id}/void`, { reason: 'غلطة' });
      await call(admin, `/api/sales/${first.id}/void`, { reason: 'غلطة' });
      await call(admin, '/api/customers/n-cust/collect', { id: uuid(), amount: 40, paymentMethod: 'cash', shiftId });
      await call(admin, '/api/cash/expense', { id: uuid(), shiftId, amount: 15, note: 'تلج' });
      await call(admin, '/api/suppliers', { id: 'n-sup', name: 'المورد', phone: '1', balance: 0 });
      const purchase = { id: uuid(), warehouseId: 'n-w1', invoiceNumber: 'P1', paymentMethod: 'credit', supplierId: 'n-sup', items: [{ inventoryItemId: 'n-milk', quantity: 20, cost: 10 }] };
      await call(admin, '/api/purchases', purchase);
      await call(admin, '/api/suppliers/n-sup/pay', { id: uuid(), amount: 50, paymentMethod: 'cash' });
      await call(admin, '/api/stock/transfer', { id: uuid(), itemId: 'n-milk', fromWarehouseId: 'n-w1', toWarehouseId: 'n-w2', quantity: 3 });
      await call(admin, '/api/stock/count', { id: uuid(), warehouseId: 'n-w1', reason: 'جرد', items: [{ itemId: 'n-milk', actualQuantity: 16 }] });
      await call(admin, `/api/purchases/${purchase.id}/void`, { reason: 'مرتجع' });
      const drift = sale({ createdAt: new Date(Date.now() - 5 * 60_000).toISOString() });
      drift.lines[0].unitPriceShown = 90;
      await call(admin, '/api/sales', drift);
      await call(admin, '/api/tables', { id: 'n-t1', name: 'طاولة 1', status: 'occupied', seats: 2, tab: { batches: [{ id: 'b1', lines: [{ lineId: 'l1', menuItemId: 'n-latte', nameAr: 'لاتيه', quantity: 1, totalItemPrice: 100 }] }] } });
      await call(admin, '/api/tables/n-t1/void-line', { lineId: 'l1', reason: 'رجّعه' });
      await call(srv.createClient(), '/api/public/orders', { tableNumber: 'طاولة 1', customerName: 'ضيف', items: [{ id: 'n-latte', quantity: 1 }] });
      await call(admin, `/api/shifts/${shiftId}/close`, { actualBalance: 0 });
      const shift2 = `n-sh-${uuid()}`;
      await call(admin, '/api/shifts/open', { id: shift2, startBalance: 0 });
      await call(admin, `/api/shifts/${shift2}/close`, { actualBalance: 0 });

      const all = await list(admin);
      const seen = new Set(all.map(n => n.kind));
      assert.deepEqual(NOTIFICATION_TYPES.map(t => t.id).filter(id => !seen.has(id)), ['sale_new'], 'every type is produced by a real operation');
      assert.equal(all.filter(n => n.kind === 'sale_void').length, 1);
      assert.match(all.find(n => n.kind === 'shift_variance').titleAr, /^عجز/);
      assert.match(all.find(n => n.kind === 'stock_transfer').messageAr, /3 l من الرئيسي إلى الفرع/);
      assert.ok(all.find(n => n.kind === 'sale_void').messageAr.includes(`\u2066${first.orderNumber}\u2069`), 'invoice numbers keep their order in Arabic');
      for (const n of all) assert.doesNotMatch(`${n.titleAr}${n.messageAr}${n.titleEn}${n.messageEn}`, /undefined|null|NaN/, n.kind);

      // The cashier sees QR orders and nothing about money or stock
      assert.deepEqual(await kinds(cashier), ['qr_order']);
      assert.deepEqual((await cashier.request('/api/sync/pull')).json.notifications.map(n => n.kind), ['qr_order']);

      // Reading and clearing belong to one user
      await call(cashier, `/api/notifications/${encodeURIComponent((await list(cashier))[0].id)}`, {}, 'PUT');
      assert.equal((await list(cashier))[0].isRead, true);
      assert.equal((await list(admin)).find(n => n.kind === 'qr_order').isRead, false);
      await call(admin, '/api/notifications/read-all', {}, 'PUT');
      assert.ok((await list(admin)).every(n => n.isRead));
      await call(cashier, '/api/notifications', undefined, 'DELETE');
      assert.deepEqual(await kinds(cashier), []);
      assert.ok((await kinds(admin)).length > 15);

      await phone.settle();
      assert.ok(phone.messages.some(m => m.url === '/#/suppliers'), 'a supplier payment reaches the phone');

      // Preferences: switch a type off, another to the phone, then quiet hours
      await call(admin, '/api/notifications/prefs', { modes: { shift_open: 'off', sale_new: 'push' } }, 'PUT');
      assert.ok(!(await kinds(admin)).includes('shift_open'));
      const shift3 = `n-sh-${uuid()}`;
      let sent = phone.messages.length;
      await call(admin, '/api/shifts/open', { id: shift3, startBalance: 0 });
      await call(admin, '/api/sales', sale({ shiftId: shift3 }));
      assert.match((await phone.waitFor(sent + 1)).at(-1), /فاتورة جديدة: 100/);
      assert.equal(phone.messages.length, sent + 1);

      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
      const hh = h => `${String((h + 24) % 24).padStart(2, '0')}:00`;
      await call(admin, '/api/notifications/prefs', { modes: { sale_new: 'push' }, quiet: { from: hh(hour - 1), to: hh(hour + 2) } }, 'PUT');
      sent = phone.messages.length;
      const before = (await list(admin)).length;
      await call(admin, '/api/sales', sale({ shiftId: shift3 }));
      await phone.waitFor(sent);
      assert.equal(phone.messages.length, sent, 'silent during quiet hours');
      assert.ok((await list(admin)).length === 100 || (await list(admin)).length > before, 'but still in the bell');

      // The device that did it is notified too, unless its user switched that off
      await call(owner, '/api/notifications/prefs', { modes: { sale_new: 'push' } }, 'PUT');
      sent = phone.messages.length;
      await call(owner, '/api/sales', sale({ shiftId: shift3 }));
      await phone.waitFor(sent + 1);
      assert.equal(phone.messages.length, sent + 1);
      await call(owner, '/api/notifications/prefs', { modes: { sale_new: 'push' }, ownDevice: false }, 'PUT');
      sent = phone.messages.length;
      await call(owner, '/api/sales', sale({ shiftId: shift3 }));
      await phone.waitFor(sent);
      assert.equal(phone.messages.length, sent);

      // A dead push service never blocks a sale
      await phone.stop();
      await call(admin, '/api/sales', sale({ shiftId: shift3 }));
    } finally {
      await srv.stop();
      await phone.stop().catch(() => {});
    }
  });
}
