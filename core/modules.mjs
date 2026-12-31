// Module registry and feature engine: the single source of truth for the cafe's sections.
// Pure ESM shared by the UI (Vite import) and the API server (dynamic import), so the super admin's
// live preview and the server's validation always agree. Types live in modules.d.mts.

// ── Registry ─────────────────────────────────────────────────────────────────

export const GROUPS = [
  { id: 'main', labelAr: 'الرئيسية', labelEn: 'Home' },
  { id: 'pos-group', labelAr: 'نقطة البيع', labelEn: 'Point of Sale' },
  { id: 'catalog', labelAr: 'الكتالوج', labelEn: 'Catalog' },
  { id: 'parties', labelAr: 'الأطراف', labelEn: 'Parties' },
  { id: 'invoices-group', labelAr: 'الفواتير', labelEn: 'Invoices' },
  { id: 'inventory-group', labelAr: 'المخزون', labelEn: 'Inventory' },
  { id: 'gaming-group', labelAr: 'الترفيه', labelEn: 'Entertainment' },
  { id: 'finance-group', labelAr: 'المالية والموظفين', labelEn: 'Finance & Staff' },
  { id: 'settings-group', labelAr: 'النظام', labelEn: 'System' },
];

// Page flags:
//   cashier    default cashier access (super admin can change it)
//   adminOnly  cashier access can never be granted
//   locked     can never be disabled (the store must always be able to reach it)
//   hidden     has a route but no sidebar entry
// Module flags: core = cannot be disabled, optional = off until the super admin enables it (capabilities can be optional too).
export const MODULES = [
  {
    id: 'dashboard', labelAr: 'لوحة التحكم', labelEn: 'Dashboard', icon: 'LayoutDashboard',
    descAr: 'ملخص المبيعات والمؤشرات', descEn: 'Sales summary and indicators',
    pages: [{ id: 'dashboard', path: '/', group: 'main', labelAr: 'لوحة التحكم', labelEn: 'Dashboard', icon: 'LayoutDashboard' }],
  },
  {
    id: 'pos', labelAr: 'نقطة البيع', labelEn: 'Point of Sale', icon: 'ShoppingCart',
    descAr: 'شاشة البيع والورديات والتقارير', descEn: 'Sales screen, shifts and reports',
    pages: [
      { id: 'pos', path: '/pos', group: 'pos-group', labelAr: 'شاشة البيع', labelEn: 'Sales Screen', icon: 'ShoppingCart', cashier: true },
      { id: 'shifts', path: '/pos/shifts', group: 'pos-group', labelAr: 'الورديات', labelEn: 'Shifts', icon: 'History' },
      { id: 'reports', path: '/pos/reports', group: 'pos-group', labelAr: 'تقارير البيع', labelEn: 'POS Reports', icon: 'BarChart' },
    ],
    caps: [
      { id: 'pos.cash', pageId: 'pos', labelAr: 'الدفع نقدي', labelEn: 'Cash payment' },
      { id: 'pos.instapay', pageId: 'pos', labelAr: 'الدفع InstaPay', labelEn: 'InstaPay payment' },
      { id: 'pos.credit', pageId: 'pos', labelAr: 'البيع الآجل', labelEn: 'Credit sale' },
      { id: 'pos.takeaway', pageId: 'pos', labelAr: 'طلبات تيك أواي', labelEn: 'Takeaway orders' },
      { id: 'pos.customer', pageId: 'pos', labelAr: 'طلبات باسم عميل', labelEn: 'Customer orders' },
      { id: 'pos.hold', pageId: 'pos', labelAr: 'تعليق الطلبات', labelEn: 'Hold orders' },
      { id: 'pos.discount', pageId: 'pos', labelAr: 'الخصم اليدوي', labelEn: 'Manual discount' },
      { id: 'pos.barcode', pageId: 'pos', labelAr: 'مسح الباركود', labelEn: 'Barcode scanning' },
      { id: 'pos.call_number', pageId: 'pos', labelAr: 'رقم النداء اليومي', labelEn: 'Daily call number' },
      { id: 'shifts.expense', pageId: 'shifts', labelAr: 'مصروف من الدرج', labelEn: 'Drawer expense' },
    ],
  },
  {
    id: 'tables', labelAr: 'الطاولات', labelEn: 'Tables', icon: 'LayoutGrid',
    descAr: 'إدارة الطاولات وطلباتها', descEn: 'Tables and their orders',
    pages: [{
      id: 'tables', path: '/tables', group: 'pos-group', labelAr: 'إدارة الطاولات', labelEn: 'Tables Management', icon: 'LayoutGrid', cashier: true, order: 1.5, // right after the sales screen
      dependsOn: [{ target: 'page:pos', kind: 'hard', impactAr: 'الطاولات بتفتح الطلب على شاشة البيع', impactEn: 'Tables open their order on the sales screen' }],
    }],
    caps: [
      { id: 'tables.tab', pageId: 'tables', labelAr: 'حسابات مفتوحة على الطاولات', labelEn: 'Open table bills' },
      { id: 'tables.split', pageId: 'tables', labelAr: 'تقسيم الشيك', labelEn: 'Split the bill' },
      { id: 'tables.move', pageId: 'tables', labelAr: 'دمج ونقل الطاولات', labelEn: 'Merge and transfer tables' },
      { id: 'tables.void_line', pageId: 'tables', labelAr: 'إلغاء صنف من طاولة', labelEn: 'Void table item' },
    ],
  },
  {
    id: 'qr', labelAr: 'منيو الـ QR', labelEn: 'QR Menu', icon: 'QrCode',
    descAr: 'العميل يشوف المنيو من موبايله، والطلب منه خيار إضافي', descEn: 'Customers see the menu on their phone; ordering is an extra option',
    pages: [{
      id: 'qr', path: '/qr', group: 'pos-group', labelAr: 'صفحة المنيو للعميل (QR)', labelEn: 'Customer menu page (QR)', icon: 'QrCode', hidden: true, public: true,
      dependsOn: [
        { target: 'page:pos', kind: 'hard', impactAr: 'منيو الـ QR مربوط بأصناف شاشة البيع', impactEn: 'The QR menu mirrors the sales screen items' },
        { target: 'page:tables', kind: 'soft', impactAr: 'العميل هيختار من الطاولات المسجلة قبل كده فقط', impactEn: 'Customers can only pick tables that already exist' },
      ],
    }, {
      // The screen inside the system that shows and prints the link to the page above.
      id: 'menu-qr', path: '/menu-qr', group: 'pos-group', labelAr: 'منيو العملاء (QR)', labelEn: 'Customer menu (QR)', icon: 'QrCode', cashier: true,
      dependsOn: [{ target: 'page:qr', kind: 'hard', impactAr: 'الشاشة دي بتعرض لينك صفحة المنيو', impactEn: 'This screen shows the link to the menu page' }],
    }],
    caps: [
      { id: 'qr.ordering', pageId: 'qr', labelAr: 'الطلب من الموبايل بالـ QR', labelEn: 'Ordering from the QR menu', optional: true },
    ],
  },
  {
    id: 'kitchen', labelAr: 'المطبخ', labelEn: 'Kitchen', icon: 'ChefHat', optional: true,
    descAr: 'شاشة تحضير الطلبات', descEn: 'Order preparation screen',
    pages: [{
      id: 'kitchen', path: '/kitchen', group: 'pos-group', labelAr: 'شاشة المطبخ', labelEn: 'Kitchen Display', icon: 'ChefHat', cashier: true,
      dependsOn: [{ target: 'page:pos', kind: 'hard', impactAr: 'المطبخ بيعرض طلبات شاشة البيع', impactEn: 'The kitchen shows sales screen orders' }],
    }],
  },
  {
    id: 'catalog', labelAr: 'الكتالوج', labelEn: 'Catalog', icon: 'Package',
    descAr: 'أصناف المنيو وتصنيفاتها', descEn: 'Menu items and categories',
    pages: [
      { id: 'menu', path: '/menu', group: 'catalog', labelAr: 'أصناف المنيو', labelEn: 'Menu Items', icon: 'Package' },
      { id: 'categories', path: '/categories', group: 'catalog', labelAr: 'التصنيفات', labelEn: 'Categories', icon: 'UtensilsCrossed' },
    ],
  },
  {
    id: 'customers', labelAr: 'العملاء', labelEn: 'Customers', icon: 'Users',
    descAr: 'بيانات العملاء والمديونيات', descEn: 'Customers and their balances',
    pages: [{ id: 'customers', path: '/customers', group: 'parties', labelAr: 'العملاء', labelEn: 'Customers', icon: 'Users' }],
  },
  {
    id: 'loyalty', labelAr: 'الولاء والنقاط', labelEn: 'Loyalty & Points', icon: 'Gift', optional: true,
    descAr: 'قواعد الخصم التلقائي ونظام النقاط للعملاء', descEn: 'Automatic discount rules and customer points',
    pages: [{
      id: 'loyalty', path: '/loyalty', group: 'parties', labelAr: 'الولاء والنقاط', labelEn: 'Loyalty', icon: 'Gift',
      dependsOn: [{ target: 'page:customers', kind: 'hard', impactAr: 'الولاء مرتبط بملفات العملاء', impactEn: 'Loyalty depends on customer profiles' }],
    }],
    caps: [
      { id: 'loyalty.redeem', pageId: 'loyalty', labelAr: 'استبدال النقاط في البيع', labelEn: 'Redeem points at checkout' },
      { id: 'loyalty.adjust', pageId: 'loyalty', labelAr: 'تعديل نقاط العميل يدويًا', labelEn: 'Manual points adjustment' },
    ],
  },
  {
    id: 'suppliers', labelAr: 'الموردون', labelEn: 'Suppliers', icon: 'Truck',
    descAr: 'بيانات الموردين وحساباتهم', descEn: 'Suppliers and their accounts',
    pages: [
      { id: 'suppliers', path: '/suppliers', group: 'parties', labelAr: 'الموردون', labelEn: 'Suppliers', icon: 'Truck' },
    ],
  },
  {
    id: 'invoices', labelAr: 'الفواتير', labelEn: 'Invoices', icon: 'Receipt',
    descAr: 'فواتير البيع وتعديلها', descEn: 'Sales invoices and edits',
    pages: [{ id: 'sales-invoices', path: '/invoices/sales', group: 'invoices-group', labelAr: 'فواتير البيع', labelEn: 'Sales Invoices', icon: 'Receipt', cashier: true }],
    caps: [
      { id: 'sales.edit', pageId: 'sales-invoices', labelAr: 'تعديل الفواتير', labelEn: 'Edit invoices' },
      { id: 'sales.delete', pageId: 'sales-invoices', labelAr: 'حذف الفواتير', labelEn: 'Delete invoices' },
      { id: 'sales.void', pageId: 'sales-invoices', labelAr: 'إلغاء الفواتير', labelEn: 'Void invoices' },
      { id: 'sales.payment_change', pageId: 'sales-invoices', labelAr: 'تغيير طريقة الدفع', labelEn: 'Change payment method' },
    ],
  },
  {
    id: 'purchases', labelAr: 'المشتريات', labelEn: 'Purchases', icon: 'ShoppingBag', optional: true,
    descAr: 'فواتير الشراء وتغذية المخزون', descEn: 'Purchase invoices that feed the stock',
    pages: [{
      id: 'purchases', path: '/purchases', group: 'invoices-group', labelAr: 'فواتير المشتريات', labelEn: 'Purchases', icon: 'ShoppingBag',
      dependsOn: [
        { target: 'page:inventory', kind: 'hard', impactAr: 'المشتريات بتضيف الكميات على المخزون', impactEn: 'Purchases add quantities to the stock' },
        { target: 'page:suppliers', kind: 'soft', impactAr: 'مش هتقدر تضيف موردين جدد للفواتير', impactEn: 'New suppliers cannot be added for invoices' },
      ],
    }],
  },
  {
    id: 'inventory', labelAr: 'المخزون', labelEn: 'Inventory', icon: 'Boxes',
    descAr: 'الأرصدة والحركة والنواقص', descEn: 'Balances, movement and shortages',
    pages: [
      { id: 'inventory', path: '/inventory', group: 'inventory-group', labelAr: 'أرصدة المخزن', labelEn: 'Stock Balances', icon: 'Package', cashier: true },
      { id: 'stock-movement', path: '/inventory/movement', group: 'inventory-group', labelAr: 'حركة المخزن', labelEn: 'Stock Movement', icon: 'BarChart' },
      { id: 'stock-shortage', path: '/inventory/shortage', group: 'inventory-group', labelAr: 'نواقص المخزون', labelEn: 'Stock Shortage', icon: 'AlertTriangle' },
    ],
    caps: [
      { id: 'inventory.transfer', pageId: 'inventory', labelAr: 'تحويل المخزون', labelEn: 'Stock transfer' },
      { id: 'inventory.count', pageId: 'inventory', labelAr: 'جرد المخزون', labelEn: 'Stock count' },
    ],
  },
  {
    id: 'warehouses', labelAr: 'المخازن', labelEn: 'Warehouses', icon: 'Warehouse', optional: true,
    descAr: 'إضافة وتعديل المخازن', descEn: 'Add and edit warehouses',
    pages: [{
      id: 'warehouses', path: '/warehouses', group: 'inventory-group', labelAr: 'المخازن', labelEn: 'Warehouses', icon: 'Warehouse',
      dependsOn: [{ target: 'page:inventory', kind: 'hard', impactAr: 'المخازن جزء من أرصدة المخزون', impactEn: 'Warehouses belong to stock balances' }],
    }],
  },
  {
    id: 'playstation', labelAr: 'البلايستيشن', labelEn: 'PlayStation', icon: 'Gamepad2',
    descAr: 'أجهزة وجلسات البلايستيشن', descEn: 'PlayStation devices and sessions',
    pages: [{ id: 'playstation', path: '/gaming/playstation', group: 'gaming-group', labelAr: 'البلايستيشن', labelEn: 'PlayStation', icon: 'Gamepad2', cashier: true }],
    caps: [
      { id: 'gaming.cafe_orders', pageId: 'playstation', labelAr: 'طلبات الكافيه على جلسات اللعب', labelEn: 'Cafe orders on gaming sessions' },
    ],
  },
  {
    id: 'billiard', labelAr: 'البينج', labelEn: 'Billiard', icon: 'CircleDot',
    descAr: 'طاولات وجلسات البينج', descEn: 'Billiard tables and sessions',
    pages: [{ id: 'billiard', path: '/gaming/billiard', group: 'gaming-group', labelAr: 'البينج', labelEn: 'Billiard', icon: 'CircleDot', cashier: true }],
  },
  {
    id: 'treasury', labelAr: 'الخزينة', labelEn: 'Treasury', icon: 'Wallet', optional: true,
    descAr: 'الإيرادات والمصروفات', descEn: 'Income and expenses',
    pages: [{ id: 'treasury', path: '/treasury', group: 'finance-group', labelAr: 'الخزينة', labelEn: 'Treasury', icon: 'Wallet' }],
  },
  {
    id: 'employees', labelAr: 'الموظفين', labelEn: 'Employees', icon: 'UserCog', optional: true,
    descAr: 'بيانات الموظفين والمرتبات', descEn: 'Staff records and salaries',
    pages: [{ id: 'employees', path: '/employees', group: 'finance-group', labelAr: 'الموظفين', labelEn: 'Employees', icon: 'UserCog', adminOnly: true }],
  },
  {
    id: 'settings', labelAr: 'النظام', labelEn: 'System', icon: 'Settings', core: true,
    descAr: 'الإعدادات والمستخدمين وسجل المراقبة', descEn: 'Settings, users and audit log',
    pages: [
      { id: 'system-settings', path: '/settings/system', group: 'settings-group', labelAr: 'إعدادات النظام', labelEn: 'System Settings', icon: 'Settings', locked: true, adminOnly: true },
      { id: 'print-settings', path: '/settings/printing', group: 'settings-group', labelAr: 'إعدادات الطباعة', labelEn: 'Printing', icon: 'Printer', locked: true, adminOnly: true },
      { id: 'users', path: '/settings/users', group: 'settings-group', labelAr: 'إدارة المستخدمين', labelEn: 'Users', icon: 'ShieldCheck', locked: true, adminOnly: true },
      { id: 'notifications', path: '/settings/notifications', group: 'settings-group', labelAr: 'الإشعارات', labelEn: 'Notifications', icon: 'Bell', cashier: true, locked: true },
      { id: 'audit', path: '/settings/audit', group: 'settings-group', labelAr: 'سجل المراقبة', labelEn: 'Audit Logs', icon: 'Activity' },
    ],
  },
];

export const PAGES = MODULES.flatMap(m => m.pages.map(p => ({ ...p, moduleId: m.id })));
export const CAPS = MODULES.flatMap(m => (m.caps ?? []).map(c => ({ ...c, moduleId: m.id })));

const MODULE_BY_ID = new Map(MODULES.map(m => [m.id, m]));
const PAGE_BY_ID = new Map(PAGES.map(p => [p.id, p]));
const CAP_BY_ID = new Map(CAPS.map(c => [c.id, c]));

/** One-click starting points. `modules: null` means the registry defaults. */
export const PRESETS = [
  { id: 'default', labelAr: 'الافتراضي', labelEn: 'Default', modules: null },
  { id: 'full', labelAr: 'كل الأقسام', labelEn: 'Everything', modules: MODULES.map(m => m.id) },
  { id: 'cafe', labelAr: 'كافيه بدون ترفيه', labelEn: 'Cafe without gaming', modules: ['dashboard', 'pos', 'tables', 'qr', 'catalog', 'customers', 'suppliers', 'invoices', 'inventory'] },
  { id: 'basic', labelAr: 'كاشير أساسي', labelEn: 'Basic cashier', modules: ['dashboard', 'pos', 'catalog', 'invoices'] },
];

/** Icon names the super admin can pick for a section. */
export const ICON_NAMES = [
  'LayoutDashboard', 'ShoppingCart', 'History', 'BarChart', 'LayoutGrid', 'QrCode', 'ChefHat', 'Package', 'UtensilsCrossed',
  'Users', 'Truck', 'Receipt', 'ShoppingBag', 'Boxes', 'AlertTriangle', 'Warehouse', 'Gamepad2', 'CircleDot', 'Wallet',
  'UserCog', 'Settings', 'ShieldCheck', 'Activity', 'Coffee', 'Star', 'Tag', 'Gift', 'Bell', 'Printer',
];

export const STORE_STATUSES = ['active', 'trial', 'suspended'];

export const DEFAULT_CONFIG = Object.freeze({
  status: 'active', statusMessage: '', trialEndsAt: null, overrides: {}, groups: {}, pages: {},
});

// ── Effective features ───────────────────────────────────────────────────────

export function labelOf(key, lang = 'ar') {
  const [kind, id] = splitKey(key);
  const def = kind === 'module' ? MODULE_BY_ID.get(id) : kind === 'page' ? PAGE_BY_ID.get(id) : CAP_BY_ID.get(id);
  return def ? (lang === 'en' ? def.labelEn : def.labelAr) : key;
}

function splitKey(key) {
  const i = String(key).indexOf(':');
  return [String(key).slice(0, i), String(key).slice(i + 1)];
}

/** Keys ('module:x' | 'page:x' | 'cap:x') that are switched on for this store. */
export function effectiveFeatures(config) {
  const overrides = config?.overrides ?? {};
  const on = new Set();

  for (const m of MODULES) {
    if (!m.core && !(overrides[`module:${m.id}`] ?? !m.optional)) continue;
    on.add(`module:${m.id}`);
    for (const p of m.pages) if (p.locked || overrides[`page:${p.id}`] !== false) on.add(`page:${p.id}`);
    for (const c of m.caps ?? []) if (overrides[`cap:${c.id}`] ?? !c.optional) on.add(`cap:${c.id}`);
  }

  // Switch off whatever lost a hard dependency, until nothing changes.
  for (let changed = true; changed;) {
    changed = false;
    for (const key of [...on]) {
      if (hardTargets(key).some(t => !on.has(t))) {
        on.delete(key);
        changed = true;
      }
    }
  }

  // A module with no working page left is effectively off.
  for (const m of MODULES) if (!m.pages.some(p => on.has(`page:${p.id}`))) on.delete(`module:${m.id}`);
  return on;
}

function hardTargets(key) {
  const [kind, id] = splitKey(key);
  if (kind === 'page') {
    const p = PAGE_BY_ID.get(id);
    return [`module:${p.moduleId}`, ...(p.dependsOn ?? []).filter(d => d.kind === 'hard').map(d => d.target)];
  }
  if (kind === 'cap') return [`page:${CAP_BY_ID.get(id).pageId}`];
  return [];
}

// ── Change analysis ──────────────────────────────────────────────────────────

const EXCLUSIVE_SETS = [
  { caps: ['pos.cash', 'pos.instapay', 'pos.credit'], ar: 'لازم تفضل طريقة دفع واحدة على الأقل مفعّلة في شاشة البيع', en: 'At least one payment method must stay enabled' },
  { caps: ['pos.takeaway', 'pos.customer'], ar: 'لازم يفضل نوع طلب واحد على الأقل مفعّل في شاشة البيع', en: 'At least one order type must stay enabled' },
];

function validateKey({ key, enabled }) {
  const [kind, id] = splitKey(key);
  const def = kind === 'module' ? MODULE_BY_ID.get(id) : kind === 'page' ? PAGE_BY_ID.get(id) : kind === 'cap' ? CAP_BY_ID.get(id) : null;
  if (!def || ![true, false, null].includes(enabled)) return { ar: 'اختيار غير معروف', en: 'Unknown option' };
  if (enabled === false && (def.core || def.locked)) {
    return { ar: `«${def.labelAr}» أساسي ولا يمكن قفله`, en: `"${def.labelEn}" is essential and cannot be disabled` };
  }
  return null;
}

/**
 * Works out what a set of changes does, without saving anything.
 * changes: [{ key, enabled: true | false | null }] (null = back to the default)
 */
export function analyzeChanges(config, changes) {
  const base = effectiveFeatures(config);
  const blocked = [];
  const cascades = [];
  const warnings = [];
  const item = (key, ar, en, causeKey = key) => ({ key, causeKey, impactAr: ar, impactEn: en });

  for (const c of changes) {
    const err = validateKey(c);
    if (err) blocked.push(item(c.key, err.ar, err.en));
  }
  if (blocked.length) return { ok: false, blocked, cascades, warnings, overrides: { ...(config?.overrides ?? {}) }, next: base };

  const overrides = { ...(config?.overrides ?? {}) };
  for (const { key, enabled } of changes) {
    if (enabled === null) delete overrides[key];
    else overrides[key] = enabled;
  }

  // Turning a module on while every page in it was switched off one by one brings its pages back.
  for (const { key, enabled } of changes) {
    const pages = enabled && key.startsWith('module:') ? MODULE_BY_ID.get(key.slice(7)).pages : [];
    if (pages.length && pages.every(p => overrides[`page:${p.id}`] === false)) {
      for (const p of pages) if (!changes.some(c => c.key === `page:${p.id}`)) delete overrides[`page:${p.id}`];
    }
  }

  // Enabling something also enables what it needs.
  const requested = new Set(changes.map(c => c.key));
  const queue = changes.filter(c => c.enabled === true).map(c => c.key);
  while (queue.length) {
    const key = queue.shift();
    // A module is useful only through its pages, so follow their needs as well.
    const needs = key.startsWith('module:')
      ? MODULE_BY_ID.get(key.slice(7)).pages.filter(p => overrides[`page:${p.id}`] !== false).flatMap(p => hardTargets(`page:${p.id}`))
      : hardTargets(key);
    for (const target of needs) {
      if (target === key || effectiveFeatures({ overrides }).has(target)) continue;
      if (requested.has(target) && overrides[target] === false) continue; // conflicting request: reported as a cascade below
      if (overrides[target] !== true) {
        overrides[target] = true;
        if (!requested.has(target)) {
          cascades.push(item(target, `هيتفعّل تلقائيًا لأن «${labelOf(key)}» محتاجه`, `Will be enabled because "${labelOf(key, 'en')}" needs it`, key));
        }
      }
      queue.push(target);
    }
  }

  const next = effectiveFeatures({ overrides });

  for (const set of EXCLUSIVE_SETS) {
    if (next.has('page:pos') && !set.caps.some(c => next.has(`cap:${c}`))) {
      const cause = changes.find(c => set.caps.includes(c.key.slice(4)))?.key ?? `cap:${set.caps[0]}`;
      blocked.push(item(cause, set.ar, set.en));
    }
  }

  // Pages that stop only because something they need was switched off.
  for (const p of PAGES) {
    const key = `page:${p.id}`;
    if (!base.has(key) || next.has(key) || overrides[key] === false || overrides[`module:${p.moduleId}`] === false) continue;
    const dep = (p.dependsOn ?? []).find(d => d.kind === 'hard' && !next.has(d.target));
    if (dep) cascades.push(item(key, `هتتقفل كمان: ${dep.impactAr}`, `Will also be disabled: ${dep.impactEn}`, dep.target));
  }

  // Soft dependencies that this change breaks.
  for (const p of PAGES) {
    if (!next.has(`page:${p.id}`)) continue;
    for (const d of p.dependsOn ?? []) {
      if (d.kind === 'soft' && !next.has(d.target) && (base.has(d.target) || !base.has(`page:${p.id}`))) {
        warnings.push(item(`page:${p.id}`, d.impactAr, d.impactEn, d.target));
      }
    }
  }
  const lost = key => base.has(key) && !next.has(key);
  if (lost('page:customers') && next.has('cap:pos.credit')) {
    warnings.push(item('cap:pos.credit', 'البيع الآجل هيفضل شغال من غير شاشة تحصيل مديونيات العملاء', 'Credit sale stays on without a screen to collect customer balances', 'page:customers'));
  }
  if (lost('page:shifts') && next.has('page:pos')) {
    warnings.push(item('page:pos', 'الكاشير هيفتح ويقفل الوردية عادي، لكن المدير مش هيقدر يراجع الورديات', 'Cashiers can still open and close shifts, but managers cannot review them', 'page:shifts'));
  }
  if (lost('page:pos')) {
    warnings.push(item('page:pos', 'المحل مش هيقدر يسجل أي بيع جديد', 'The store will not be able to record new sales'));
  }

  return { ok: blocked.length === 0, blocked, cascades, warnings, overrides, next };
}

/** Changes that take the store from its current state to a preset. */
export function presetChanges(config, presetId) {
  const preset = PRESETS.find(p => p.id === presetId);
  if (!preset) return [];
  const current = config?.overrides ?? {};
  const changes = [];
  // A preset is a clean slate for pages and capabilities too.
  for (const key of Object.keys(current)) if (!key.startsWith('module:')) changes.push({ key, enabled: null });
  for (const m of MODULES) {
    if (m.core) continue;
    const key = `module:${m.id}`;
    const want = preset.modules ? preset.modules.includes(m.id) : !m.optional;
    const isDefault = want === !m.optional;
    const target = isDefault ? null : want;
    if ((current[key] ?? null) !== target) changes.push({ key, enabled: target });
  }
  return changes;
}

// ── Store status ─────────────────────────────────────────────────────────────

/** Whether the store may work right now: { open, reason: null | 'suspended' | 'trial_expired', message } */
export function storeState(config, now = Date.now()) {
  const c = { ...DEFAULT_CONFIG, ...config };
  if (c.status === 'suspended') return { open: false, reason: 'suspended', message: c.statusMessage };
  if (c.status === 'trial' && c.trialEndsAt && new Date(c.trialEndsAt).getTime() <= now) {
    return { open: false, reason: 'trial_expired', message: c.statusMessage };
  }
  return { open: true, reason: null, message: '' };
}

// ── Sidebar ──────────────────────────────────────────────────────────────────

/** Page definition with the super admin's custom name, icon, group, order and cashier access applied. */
export function resolvePage(config, pageId) {
  const def = PAGE_BY_ID.get(pageId);
  if (!def) return null;
  const custom = config?.pages?.[pageId] ?? {};
  return {
    ...def,
    labelAr: custom.labelAr || def.labelAr,
    labelEn: custom.labelEn || def.labelEn,
    icon: custom.icon || def.icon,
    group: custom.group && groupExists(config, custom.group) ? custom.group : def.group,
    order: custom.order ?? def.order ?? PAGES.findIndex(p => p.id === pageId),
    cashier: def.adminOnly ? false : custom.cashier ?? Boolean(def.cashier),
  };
}

function groupExists(config, id) {
  return GROUPS.some(g => g.id === id) || Boolean(config?.groups?.[id]);
}

export function resolveGroups(config) {
  const custom = config?.groups ?? {};
  const builtIn = GROUPS.map((g, i) => ({
    ...g,
    labelAr: custom[g.id]?.labelAr || g.labelAr,
    labelEn: custom[g.id]?.labelEn || g.labelEn,
    order: custom[g.id]?.order ?? i,
    builtIn: true,
  }));
  const added = Object.entries(custom)
    .filter(([id]) => !GROUPS.some(g => g.id === id))
    .map(([id, g]) => ({ id, labelAr: g.labelAr, labelEn: g.labelEn || g.labelAr, order: g.order ?? GROUPS.length, builtIn: false }));
  return [...builtIn, ...added].sort((a, b) => a.order - b.order);
}

export function canOpenPage(config, features, pageId, role) {
  if (!features.has(`page:${pageId}`)) return false;
  const page = resolvePage(config, pageId);
  return role === 'admin' || Boolean(page.public || page.cashier);
}

/** Sidebar for a role ('admin' | 'cashier'): only groups that have something to show. */
export function buildNav(config, role) {
  const features = effectiveFeatures(config);
  const pages = PAGES
    .filter(p => !p.hidden && canOpenPage(config, features, p.id, role))
    .map(p => resolvePage(config, p.id))
    .sort((a, b) => a.order - b.order);
  return resolveGroups(config)
    .map(g => ({ ...g, items: pages.filter(p => p.group === g.id) }))
    .filter(g => g.items.length > 0);
}

/** Validates and trims a layout payload from the super admin. Throws an Error with an Arabic message. */
export function sanitizeLayout(input) {
  const text = (v, max = 40) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
  const order = v => (Number.isInteger(v) && v >= 0 && v < 1000 ? v : undefined);
  const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
  const groups = {};
  const pages = {};

  for (const [id, g] of Object.entries(input?.groups ?? {})) {
    const builtIn = GROUPS.some(x => x.id === id);
    if (!builtIn && !/^custom-[a-z0-9]{1,20}$/.test(id)) throw new Error('مجموعة غير صالحة');
    const clean = compact({ labelAr: text(g?.labelAr), labelEn: text(g?.labelEn), order: order(g?.order) });
    if (!builtIn && !clean.labelAr) throw new Error('اكتب اسم المجموعة الجديدة');
    if (Object.keys(clean).length) groups[id] = clean;
  }
  if (Object.keys(groups).length > 40) throw new Error('عدد المجموعات كبير جدًا');

  for (const [id, p] of Object.entries(input?.pages ?? {})) {
    const def = PAGE_BY_ID.get(id);
    if (!def) throw new Error('صفحة غير معروفة');
    if (p?.icon && !ICON_NAMES.includes(p.icon)) throw new Error('أيقونة غير معروفة');
    if (p?.group && !groupExists({ groups }, p.group)) throw new Error('المجموعة المختارة غير موجودة');
    const clean = compact({
      labelAr: text(p?.labelAr), labelEn: text(p?.labelEn), icon: p?.icon || undefined, group: p?.group || undefined, order: order(p?.order),
      cashier: !def.adminOnly && typeof p?.cashier === 'boolean' ? p.cashier : undefined,
    });
    if (Object.keys(clean).length) pages[id] = clean;
  }
  return { groups, pages };
}

// ── API guard ────────────────────────────────────────────────────────────────

// Which pages legitimately write to each API resource. A write is refused only when all of them are off.
// Orders, treasury, shifts, counters and employees are side effects of several screens and are never
// blocked per module, so a sale made offline just before a change is not lost.
const RESOURCE_WRITERS = {
  categories: ['categories', 'menu'],
  menu: ['menu'],
  tables: ['tables'],
  customers: ['customers', 'pos'],
  suppliers: ['suppliers', 'purchases'],
  inventory: ['inventory', 'purchases'],
  'stock-movements': ['inventory', 'stock-movement', 'purchases'],
  stock: ['inventory', 'stock-movement'],
  warehouses: ['warehouses', 'inventory'],
  purchases: ['purchases'],
  sales: ['pos', 'tables', 'playstation', 'billiard'],
  loyalty: ['loyalty'],
  cash: ['pos', 'shifts', 'treasury'],
};

/** Is this API write (method + path under /api) allowed with these features? */
export function isWriteAllowed(features, method, path, body) {
  const cleanPath = path.split('?')[0];
  if (cleanPath === '/cash/expense') return features.has('cap:shifts.expense');
  if (/^\/sales\/[^/]+\/void$/.test(cleanPath)) return features.has('cap:sales.void');
  if (/^\/sales\/[^/]+\/payment-method$/.test(cleanPath)) return features.has('cap:sales.payment_change');
  if (cleanPath === '/stock/transfer') return features.has('cap:inventory.transfer');
  if (cleanPath === '/stock/count') return features.has('cap:inventory.count');
  if (/^\/tables\/[^/]+\/void-line$/.test(cleanPath)) return features.has('cap:tables.void_line');
  if (/^\/orders\/[^/]+\/kitchen-status$/.test(cleanPath)) return features.has('page:kitchen');
  if (/^\/gaming\/sessions\/[^/]+\/tab$/.test(cleanPath)) return features.has('cap:gaming.cafe_orders');
  if (/^\/customers\/[^/]+\/points\/adjust$/.test(cleanPath)) return features.has('cap:loyalty.adjust');
  if (cleanPath === '/loyalty/quote') return features.has('page:loyalty');
  if (cleanPath === '/sales' && method === 'POST') {
    const hasManualDisc = Number(body?.discount || 0) > 0 || Number(body?.discountValue || 0) > 0
      || (Array.isArray(body?.lines) && body.lines.some(l => Number(l?.discountValue || 0) > 0));
    if (hasManualDisc && !features.has('cap:pos.discount')) return false;
  }

  // Marking an item out of stock is part of selling, not of editing the menu.
  if (/^\/menu\/[^/]+\/availability$/.test(cleanPath)) return features.has('page:pos') || features.has('page:menu');

  const [resource] = cleanPath.replace(/^\/+/, '').split('/');
  const anyOn = ids => ids.some(id => features.has(`page:${id}`));
  if (resource === 'gaming') {
    // A session that was already running must still be able to end.
    if (method === 'PUT' && path.includes('/sessions/')) return true;
    const type = body?.deviceType ?? body?.type;
    return anyOn(type === 'playstation' || type === 'billiard' ? [type] : ['playstation', 'billiard']);
  }
  // Staff may still finish QR orders that arrived before the page was switched off.
  if (resource === 'customer-orders') return method !== 'POST' || features.has('cap:qr.ordering');
  if (resource === 'public') return features.has('cap:qr.ordering');
  // A bill that is already open on a table can still be settled after the section is switched off.
  if (resource === 'tables' && method === 'PUT') return anyOn(['tables', 'pos']);
  const writers = RESOURCE_WRITERS[resource];
  return !writers || anyOn(writers);
}
