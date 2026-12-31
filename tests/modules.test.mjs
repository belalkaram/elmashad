import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeChanges, buildNav, canOpenPage, effectiveFeatures, isWriteAllowed, MODULES, presetChanges, resolvePage, sanitizeLayout, storeState,
} from '../core/modules.mjs';

const off = key => ({ key, enabled: false });
const on = key => ({ key, enabled: true });

test('defaults match the original fixed sidebar', () => {
  const paths = buildNav({}, 'admin').flatMap(g => g.items.map(i => i.path));
  assert.deepEqual(paths, [
    '/', '/pos', '/tables', '/pos/shifts', '/pos/reports', '/menu-qr', '/menu', '/categories', '/customers', '/suppliers', '/invoices/sales',
    '/inventory', '/inventory/movement', '/inventory/shortage', '/gaming/playstation', '/gaming/billiard', '/settings/system', '/settings/printing', '/settings/users', '/settings/notifications', '/settings/audit',
  ]);
  const cashier = buildNav({}, 'cashier').flatMap(g => g.items.map(i => i.path)).sort();
  assert.deepEqual(cashier, ['/gaming/billiard', '/gaming/playstation', '/inventory', '/invoices/sales', '/menu-qr', '/pos', '/settings/notifications', '/tables']);
});

test('closing POS cascades to tables and QR ordering', () => {
  const a = analyzeChanges({}, [off('module:pos')]);
  assert.ok(a.ok);
  assert.deepEqual(a.cascades.map(c => c.key).sort(), ['page:menu-qr', 'page:qr', 'page:tables']);
  assert.ok(!a.next.has('module:tables'));
});

test('enabling purchases brings back the inventory it needs', () => {
  const a = analyzeChanges({ overrides: { 'module:inventory': false } }, [on('module:purchases')]);
  assert.ok(a.next.has('page:purchases') && a.next.has('page:inventory'));
  assert.ok(a.cascades.some(c => c.key === 'module:inventory'));
});

test('core sections, last payment method and unknown keys are refused', () => {
  assert.ok(!analyzeChanges({}, [off('module:settings')]).ok);
  assert.ok(!analyzeChanges({}, [off('page:users')]).ok);
  assert.ok(!analyzeChanges({}, [off('cap:pos.cash'), off('cap:pos.instapay'), off('cap:pos.credit')]).ok);
  assert.ok(!analyzeChanges({}, [off('module:nope')]).ok);
  assert.ok(analyzeChanges({}, [off('cap:pos.cash'), off('cap:pos.credit')]).ok);
});

test('re-enabling a module whose pages were all closed one by one works', () => {
  const overrides = { 'page:menu': false, 'page:categories': false };
  assert.ok(!effectiveFeatures({ overrides }).has('module:catalog'));
  assert.ok(analyzeChanges({ overrides }, [on('module:catalog')]).next.has('page:menu'));
});

test('every preset can be applied from any other preset', () => {
  for (const from of ['default', 'full', 'cafe', 'basic']) {
    const start = analyzeChanges({}, presetChanges({}, from));
    for (const to of ['default', 'full', 'cafe', 'basic']) {
      const a = analyzeChanges({ overrides: start.overrides }, presetChanges({ overrides: start.overrides }, to));
      assert.ok(a.ok);
      assert.deepEqual(presetChanges({ overrides: a.overrides }, to), [], `${from} -> ${to}`);
    }
  }
  assert.equal([...analyzeChanges({}, presetChanges({}, 'full')).next].filter(k => k.startsWith('module:')).length, MODULES.length);
});

test('layout: rename, move, cashier access and invalid input', () => {
  const layout = sanitizeLayout({
    groups: { 'custom-a1': { labelAr: 'الصالة' } },
    pages: { pos: { labelAr: ' الكاشير ', group: 'custom-a1' }, reports: { cashier: true }, users: { cashier: true } },
  });
  assert.equal(resolvePage(layout, 'pos').labelAr, 'الكاشير');
  assert.equal(buildNav(layout, 'admin').find(g => g.id === 'custom-a1').items[0].id, 'pos');
  const features = effectiveFeatures({});
  assert.ok(canOpenPage(layout, features, 'reports', 'cashier'));
  assert.ok(!canOpenPage(layout, features, 'users', 'cashier'));
  assert.ok(canOpenPage({}, features, 'qr', 'cashier'));
  assert.throws(() => sanitizeLayout({ pages: { pos: { group: 'missing' } } }));
  assert.throws(() => sanitizeLayout({ pages: { pos: { icon: 'Evil' } } }));
});

test('store state', () => {
  assert.ok(storeState({}).open);
  assert.equal(storeState({ status: 'suspended' }).reason, 'suspended');
  assert.equal(storeState({ status: 'trial', trialEndsAt: '2020-01-01' }).reason, 'trial_expired');
  assert.ok(storeState({ status: 'trial', trialEndsAt: '2999-01-01' }).open);
});

test('API writes follow the sections', () => {
  const f = changes => analyzeChanges({}, changes).next;
  const noPs = f([off('module:playstation')]);
  assert.ok(!isWriteAllowed(noPs, 'POST', '/gaming/sessions', { deviceType: 'playstation' }));
  assert.ok(isWriteAllowed(noPs, 'POST', '/gaming/sessions', { deviceType: 'billiard' }));
  assert.ok(isWriteAllowed(noPs, 'PUT', '/gaming/sessions/s1', { deviceType: 'playstation' }), 'a running session can still end');
  const noQr = f([off('module:qr')]);
  assert.ok(!isWriteAllowed(noQr, 'POST', '/customer-orders', {}));
  assert.ok(!isWriteAllowed(noQr, 'POST', '/public/orders', {}));
  assert.ok(isWriteAllowed(noQr, 'PUT', '/customer-orders/1', {}));
  assert.ok(isWriteAllowed(f([off('module:customers')]), 'POST', '/customers', {}), 'POS still adds customers');
  assert.ok(isWriteAllowed(f([off('module:pos')]), 'POST', '/orders', {}), 'offline sales are never lost');

  // Batch 1 new capabilities & routes
  assert.ok(!isWriteAllowed(f([off('cap:shifts.expense')]), 'POST', '/cash/expense', {}));
  assert.ok(!isWriteAllowed(f([off('cap:sales.void')]), 'POST', '/sales/123/void', {}));
  assert.ok(!isWriteAllowed(f([off('cap:sales.payment_change')]), 'POST', '/sales/123/payment-method', {}));
  assert.ok(!isWriteAllowed(f([off('cap:inventory.transfer')]), 'POST', '/stock/transfer', {}));
  assert.ok(!isWriteAllowed(f([off('cap:inventory.count')]), 'POST', '/stock/count', {}));
  assert.ok(isWriteAllowed(f([]), 'POST', '/sales/123/void', {}));
});
