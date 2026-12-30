// Shared RBAC Permission Engine & Role Catalog for both UI (Vite ESM) and Express backend (Node 22+ ESM/CJS).
import { buildNav, canOpenPage, effectiveFeatures } from './modules.mjs';

export const ACTIONS = [
  'view', 'create', 'update', 'delete', 'void', 'discount', 'approve', 'manage', 'export', 'print',
];

export const ACTION_LABELS = {
  view: { ar: 'عرض', en: 'View' },
  create: { ar: 'إضافة', en: 'Create' },
  update: { ar: 'تعديل', en: 'Edit' },
  delete: { ar: 'حذف', en: 'Delete' },
  void: { ar: 'إلغاء', en: 'Void' },
  discount: { ar: 'خصم', en: 'Discount' },
  approve: { ar: 'تحصيل / سداد', en: 'Collect / Pay' },
  manage: { ar: 'إدارة', en: 'Manage' },
  export: { ar: 'تصدير', en: 'Export' },
  print: { ar: 'طباعة', en: 'Print' },
};

export const SCOPE_LABELS = {
  own: { ar: 'سجلاته فقط', en: 'Own only' },
  all: { ar: 'الكل', en: 'All' },
};

export const FIELD_ACCESS_LABELS = {
  write: { ar: 'تعديل', en: 'Edit' },
  read: { ar: 'عرض فقط', en: 'Read only' },
  hidden: { ar: 'مخفي', en: 'Hidden' },
};

const SCOPE_RANK = { own: 1, all: 2 };
const FIELD_RANK = { hidden: 0, read: 1, write: 2 };

export const PERMISSION_CATALOG = [
  { id: 'dashboard', labelAr: 'لوحة التحكم', labelEn: 'Dashboard', groupAr: 'الرئيسية', groupEn: 'Home', actions: ['view'], pages: ['dashboard'], scoped: false, fields: [] },
  { id: 'pos', labelAr: 'شاشة البيع', labelEn: 'POS Screen', groupAr: 'نقطة البيع', groupEn: 'POS', actions: ['view', 'create', 'discount', 'print'], pages: ['pos'], scoped: false, fields: [] },
  { id: 'shifts', labelAr: 'الورديات', labelEn: 'Shifts', groupAr: 'نقطة البيع', groupEn: 'POS', actions: ['view', 'create', 'manage', 'print'], pages: ['shifts'], scoped: true, fields: [] },
  { id: 'reports', labelAr: 'تقارير البيع والأرباح', labelEn: 'Reports', groupAr: 'نقطة البيع', groupEn: 'POS', actions: ['view', 'export', 'print'], pages: ['reports'], scoped: false, fields: [] },
  { id: 'tables', labelAr: 'الطاولات والصالة', labelEn: 'Tables', groupAr: 'نقطة البيع', groupEn: 'POS', actions: ['view', 'create', 'update', 'delete', 'void'], pages: ['tables'], scoped: false, fields: [] },
  { id: 'kitchen', labelAr: 'شاشة المطبخ', labelEn: 'Kitchen Display', groupAr: 'نقطة البيع', groupEn: 'POS', actions: ['view', 'update'], pages: ['kitchen'], scoped: false, fields: [] },
  {
    id: 'menu', labelAr: 'أصناف المنيو', labelEn: 'Menu Items', groupAr: 'الكتالوج', groupEn: 'Catalog',
    actions: ['view', 'create', 'update', 'delete'], pages: ['menu'], scoped: false,
    fields: [{ name: 'cost', labelAr: 'سعر التكلفة', labelEn: 'Cost Price' }],
  },
  { id: 'categories', labelAr: 'التصنيفات', labelEn: 'Categories', groupAr: 'الكتالوج', groupEn: 'Catalog', actions: ['view', 'create', 'update', 'delete'], pages: ['categories'], scoped: false, fields: [] },
  { id: 'customers', labelAr: 'العملاء والتحصيل', labelEn: 'Customers', groupAr: 'الأطراف', groupEn: 'Parties', actions: ['view', 'create', 'update', 'delete', 'approve'], pages: ['customers'], scoped: false, fields: [] },
  { id: 'loyalty', labelAr: 'الولاء والنقاط', labelEn: 'Loyalty', groupAr: 'الأطراف', groupEn: 'Parties', actions: ['view', 'create', 'update', 'delete', 'manage'], pages: ['loyalty'], scoped: false, fields: [] },
  { id: 'suppliers', labelAr: 'الموردون والسداد', labelEn: 'Suppliers', groupAr: 'الأطراف', groupEn: 'Parties', actions: ['view', 'create', 'update', 'delete', 'approve'], pages: ['suppliers'], scoped: false, fields: [] },
  { id: 'sales_invoices', labelAr: 'فواتير البيع', labelEn: 'Sales Invoices', groupAr: 'الفواتير', groupEn: 'Invoices', actions: ['view', 'void', 'update', 'export', 'print'], pages: ['sales-invoices'], scoped: true, fields: [] },
  { id: 'purchases', labelAr: 'فواتير المشتريات', labelEn: 'Purchases', groupAr: 'الفواتير', groupEn: 'Invoices', actions: ['view', 'create', 'void', 'print'], pages: ['purchases'], scoped: false, fields: [] },
  {
    id: 'inventory', labelAr: 'أرصدة المخزن', labelEn: 'Inventory', groupAr: 'المخزون', groupEn: 'Inventory',
    actions: ['view', 'create', 'update', 'delete', 'manage'], pages: ['inventory'], scoped: false,
    fields: [{ name: 'costPerUnit', labelAr: 'تكلفة الوحدة', labelEn: 'Unit Cost' }],
  },
  { id: 'stock_movements', labelAr: 'حركة ونواقص المخزون', labelEn: 'Stock Movements & Shortages', groupAr: 'المخزون', groupEn: 'Inventory', actions: ['view', 'export', 'print'], pages: ['stock-movement', 'stock-shortage'], scoped: false, fields: [] },
  { id: 'warehouses', labelAr: 'المخازن', labelEn: 'Warehouses', groupAr: 'المخزون', groupEn: 'Inventory', actions: ['view', 'create', 'update', 'delete'], pages: ['warehouses'], scoped: false, fields: [] },
  { id: 'gaming', labelAr: 'البلايستيشن والبينج', labelEn: 'Gaming & Billiard', groupAr: 'الترفيه', groupEn: 'Entertainment', actions: ['view', 'create', 'update', 'delete', 'manage'], pages: ['playstation', 'billiard'], scoped: false, fields: [] },
  { id: 'treasury', labelAr: 'الخزينة', labelEn: 'Treasury', groupAr: 'المالية والموظفين', groupEn: 'Finance & Staff', actions: ['view', 'create', 'update', 'delete'], pages: ['treasury'], scoped: false, fields: [] },
  { id: 'employees', labelAr: 'الموظفون والحضور والسلف', labelEn: 'Employees & Loans', groupAr: 'المالية والموظفين', groupEn: 'Finance & Staff', actions: ['view', 'create', 'update', 'delete'], pages: ['employees'], scoped: false, fields: [] },
  { id: 'users', labelAr: 'المستخدمون والأدوار', labelEn: 'Users & Roles', groupAr: 'النظام', groupEn: 'System', actions: ['view', 'create', 'update', 'delete', 'manage'], pages: ['users'], scoped: false, fields: [] },
  { id: 'settings', labelAr: 'إعدادات النظام', labelEn: 'System Settings', groupAr: 'النظام', groupEn: 'System', actions: ['view', 'update'], pages: ['system-settings', 'print-settings'], scoped: false, fields: [] },
  { id: 'audit_log', labelAr: 'سجل المراقبة', labelEn: 'Audit Logs', groupAr: 'النظام', groupEn: 'System', actions: ['view', 'export'], pages: ['audit'], scoped: false, fields: [] },
];

export const RESOURCE_BY_ID = new Map(PERMISSION_CATALOG.map(r => [r.id, r]));

// Actions that only exist when a tenant capability is switched on (any one of the listed caps is enough).
export const ACTION_CAPS = {
  'pos:discount': ['pos.discount'],
  'sales_invoices:void': ['sales.void'],
  'sales_invoices:update': ['sales.payment_change', 'sales.edit'],
  'tables:void': ['tables.void_line'],
  'loyalty:manage': ['loyalty.adjust'],
  'inventory:manage': ['inventory.transfer', 'inventory.count'],
};

/**
 * Keeps only what this tenant actually has: a resource is shown when at least one of its pages is
 * switched on (module/page toggles + dependencies), and a gated action only when one of its caps is on.
 * `features` is the Set returned by effectiveFeatures(config) in modules.mjs.
 */
export function filterCatalogForFeatures(catalog, features) {
  return (catalog || [])
    .filter(res => res.pages.some(p => features.has(`page:${p}`)))
    .map(res => ({
      ...res,
      actions: res.actions.filter(a => {
        const caps = ACTION_CAPS[`${res.id}:${a}`];
        return !caps || caps.some(c => features.has(`cap:${c}`));
      }),
    }))
    .filter(res => res.actions.length > 0);
}

export const PAGE_RESOURCE = Object.fromEntries(
  PERMISSION_CATALOG.flatMap(r => r.pages.map(p => [p, r.id]))
);

function g(resource, actions, scope = 'all') {
  return actions.map(action => ({ resource, action, scope }));
}

function allOf(resource, scope = 'all') {
  const res = RESOURCE_BY_ID.get(resource);
  return (res ? res.actions : ['view']).map(action => ({ resource, action, scope }));
}

const HIDE_COSTS = [
  { resource: 'menu', field: 'cost', access: 'hidden' },
  { resource: 'inventory', field: 'costPerUnit', access: 'hidden' },
];

export const SYSTEM_ROLES = {
  admin: {
    slug: 'admin',
    nameAr: 'مدير النظام',
    nameEn: 'System Admin',
    isSystem: true,
    superuser: true,
    homePath: '/',
    grants: [],
    fieldRules: [],
  },
  manager: {
    slug: 'manager',
    nameAr: 'مدير فرع',
    nameEn: 'Branch Manager',
    isSystem: true,
    superuser: false,
    homePath: '/',
    grants: [
      ...allOf('dashboard'),
      ...allOf('pos'),
      ...allOf('shifts', 'all'),
      ...allOf('reports'),
      ...allOf('tables'),
      ...allOf('kitchen'),
      ...allOf('menu'),
      ...allOf('categories'),
      ...allOf('customers'),
      ...allOf('loyalty'),
      ...allOf('suppliers'),
      ...allOf('sales_invoices', 'all'),
      ...allOf('purchases'),
      ...allOf('inventory'),
      ...allOf('stock_movements'),
      ...allOf('warehouses'),
      ...allOf('gaming'),
      ...allOf('treasury'),
      ...g('employees', ['view', 'create', 'update']),
      ...g('audit_log', ['view']),
    ],
    fieldRules: [],
  },
  accountant: {
    slug: 'accountant',
    nameAr: 'محاسب',
    nameEn: 'Accountant',
    isSystem: true,
    superuser: false,
    homePath: '/',
    grants: [
      ...allOf('dashboard'),
      ...allOf('reports'),
      ...g('treasury', ['view', 'create', 'update']),
      ...g('sales_invoices', ['view', 'export', 'print'], 'all'),
      ...allOf('purchases'),
      ...g('customers', ['view', 'create', 'update', 'approve']),
      ...g('suppliers', ['view', 'create', 'update', 'approve']),
      ...g('shifts', ['view', 'print'], 'all'),
      ...g('inventory', ['view']),
      ...allOf('stock_movements'),
      ...g('warehouses', ['view']),
      ...g('menu', ['view']),
      ...g('categories', ['view']),
      ...g('audit_log', ['view']),
    ],
    fieldRules: [],
  },
  cashier: {
    slug: 'cashier',
    nameAr: 'كاشير',
    nameEn: 'Cashier',
    isSystem: true,
    superuser: false,
    homePath: '/pos',
    grants: [
      ...g('pos', ['view', 'create', 'discount', 'print']),
      ...g('tables', ['view', 'create', 'update']),
      ...g('kitchen', ['view', 'update']),
      ...g('customers', ['view', 'create', 'update', 'approve']),
      ...g('sales_invoices', ['view', 'print'], 'own'),
      ...g('shifts', ['view', 'create', 'print'], 'own'),
      ...g('gaming', ['view', 'create', 'update']),
      ...g('inventory', ['view']),
      ...g('loyalty', ['view']),
      ...g('menu', ['view']),
      ...g('categories', ['view']),
    ],
    fieldRules: [...HIDE_COSTS],
  },
  chef: {
    slug: 'chef',
    nameAr: 'شيف',
    nameEn: 'Chef',
    isSystem: true,
    superuser: false,
    homePath: '/kitchen',
    grants: [
      ...g('kitchen', ['view', 'update']),
      ...g('menu', ['view']),
      ...g('categories', ['view']),
      ...g('inventory', ['view']),
      ...g('stock_movements', ['view']),
    ],
    fieldRules: [...HIDE_COSTS],
  },
  waiter: {
    slug: 'waiter',
    nameAr: 'ويتر',
    nameEn: 'Waiter',
    isSystem: true,
    superuser: false,
    homePath: '/tables',
    grants: [
      ...g('tables', ['view', 'update']),
      ...g('pos', ['view', 'create']),
      ...g('kitchen', ['view']),
      ...g('menu', ['view']),
      ...g('categories', ['view']),
    ],
    fieldRules: [...HIDE_COSTS],
  },
  barista: {
    slug: 'barista',
    nameAr: 'باريستا',
    nameEn: 'Barista',
    isSystem: true,
    superuser: false,
    homePath: '/kitchen',
    grants: [
      ...g('kitchen', ['view', 'update']),
      ...g('pos', ['view', 'create', 'print']),
      ...g('tables', ['view', 'update']),
      ...g('menu', ['view']),
      ...g('categories', ['view']),
    ],
    fieldRules: [...HIDE_COSTS],
  },
  inventory_manager: {
    slug: 'inventory_manager',
    nameAr: 'أمين مخزن',
    nameEn: 'Inventory Manager',
    isSystem: true,
    superuser: false,
    homePath: '/inventory',
    grants: [
      ...allOf('inventory'),
      ...allOf('stock_movements'),
      ...allOf('warehouses'),
      ...g('purchases', ['view', 'create', 'print']),
      ...g('suppliers', ['view']),
      ...g('menu', ['view']),
      ...g('categories', ['view']),
    ],
    fieldRules: [],
  },
  purchasing_officer: {
    slug: 'purchasing_officer',
    nameAr: 'مسؤول مشتريات',
    nameEn: 'Purchasing Officer',
    isSystem: true,
    superuser: false,
    homePath: '/purchases',
    grants: [
      ...allOf('purchases'),
      ...allOf('suppliers'),
      ...g('inventory', ['view']),
      ...g('stock_movements', ['view']),
      ...g('warehouses', ['view']),
      ...g('menu', ['view']),
    ],
    fieldRules: [],
  },
};

export const ROLE_SYNONYMS = {
  'مدير النظام': 'admin',
  admin: 'admin',
  'مدير': 'manager',
  'مدير فرع': 'manager',
  manager: 'manager',
  branch_manager: 'manager',
  'محاسب': 'accountant',
  accountant: 'accountant',
  'كاشير': 'cashier',
  cashier: 'cashier',
  'شيف': 'chef',
  chef: 'chef',
  'ويتر': 'waiter',
  waiter: 'waiter',
  'باريستا': 'barista',
  barista: 'barista',
  'أمين مخزن': 'inventory_manager',
  inventory_manager: 'inventory_manager',
  'مسؤول مشتريات': 'purchasing_officer',
  purchasing_officer: 'purchasing_officer',
};

export function normalizeRoleSlug(raw, allowedCustomSlugs = null) {
  const s = String(raw || '').trim();
  const lower = s.toLowerCase();
  if (ROLE_SYNONYMS[s]) return ROLE_SYNONYMS[s];
  if (ROLE_SYNONYMS[lower]) return ROLE_SYNONYMS[lower];
  if (SYSTEM_ROLES[lower]) return lower;
  if (allowedCustomSlugs && allowedCustomSlugs.has(lower)) return lower;
  if (/^[a-z][a-z0-9_]{1,40}$/.test(lower)) return lower;
  return 'cashier';
}

export const EMPTY_PERMISSIONS = Object.freeze({
  superuser: false,
  grants: {},
  fields: {},
});

function widerScope(a, b) {
  return !a || (SCOPE_RANK[b] || 0) > (SCOPE_RANK[a] || 0) ? b : a;
}

export function compilePermissions(roles) {
  const out = {
    superuser: false,
    grants: {},
    fields: {},
  };
  for (const role of roles || []) {
    if (!role) continue;
    if (role.superuser) {
      out.superuser = true;
      return out;
    }
    for (const gr of role.grants || []) {
      if (!gr || typeof gr.resource !== 'string' || typeof gr.action !== 'string') continue;
      const k = `${gr.resource}:${gr.action}`;
      out.grants[k] = widerScope(out.grants[k], gr.scope === 'own' ? 'own' : 'all');
    }
    for (const fr of role.fieldRules || []) {
      if (!fr || typeof fr.resource !== 'string' || typeof fr.field !== 'string') continue;
      const fk = `${fr.resource}.${fr.field}`;
      if (!out.fields[fk] || (FIELD_RANK[fr.access] ?? 2) > (FIELD_RANK[out.fields[fk]] ?? 0)) {
        out.fields[fk] = fr.access;
      }
    }
  }
  return out;
}

export function compileRole(roleOrSlug) {
  const def = typeof roleOrSlug === 'string'
    ? (SYSTEM_ROLES[normalizeRoleSlug(roleOrSlug)] || SYSTEM_ROLES.cashier)
    : (roleOrSlug || SYSTEM_ROLES.cashier);
  return compilePermissions([def]);
}

export function scopeOf(set, resource, action) {
  if (!set) return null;
  if (set.superuser) return 'all';
  return set.grants?.[`${resource}:${action}`] || set.grants?.[`${resource}:*`] || null;
}

export function can(set, resource, action = 'view') {
  return scopeOf(set, resource, action) !== null;
}

export function fieldAccess(set, resource, field) {
  if (!set) return 'hidden';
  if (set.superuser) return 'write';
  const explicit = set.fields?.[`${resource}.${field}`];
  const derived = (can(set, resource, 'update') || can(set, resource, 'create'))
    ? 'write'
    : can(set, resource, 'view') ? 'read' : 'hidden';
  if (!explicit) return derived;
  return (FIELD_RANK[explicit] ?? 2) <= (FIELD_RANK[derived] ?? 0) ? explicit : derived;
}

export function shouldHideCosts(set) {
  if (!set || set.superuser) return false;
  return fieldAccess(set, 'menu', 'cost') === 'hidden'
    || fieldAccess(set, 'inventory', 'costPerUnit') === 'hidden';
}

export function isOwnShiftOnly(set) {
  if (!set || set.superuser) return false;
  const shiftScope = scopeOf(set, 'shifts', 'view');
  const invoiceScope = scopeOf(set, 'sales_invoices', 'view');
  return shiftScope === 'own' || (shiftScope === null && invoiceScope === 'own');
}

export function canOpenPageWithPerms(config, features, pageId, permissions, legacyRole) {
  if (!features.has(`page:${pageId}`)) return false;
  if (pageId === 'qr') return true;
  if (permissions?.superuser || legacyRole === 'admin') return true;
  const resource = PAGE_RESOURCE[pageId];
  if (!resource) return canOpenPage(config, features, pageId, 'cashier');
  return can(permissions, resource, 'view');
}

export function buildNavForPerms(config, permissions, legacyRole) {
  if (permissions?.superuser || legacyRole === 'admin') {
    return buildNav(config, 'admin');
  }
  const features = effectiveFeatures(config);
  const allGroups = buildNav(config, 'admin');
  return allGroups
    .map(group => ({
      ...group,
      items: group.items.filter(page => canOpenPageWithPerms(config, features, page.id, permissions, legacyRole)),
    }))
    .filter(group => group.items.length > 0);
}

export function firstAccessiblePath(config, permissions, legacyRole, preferredHome = '/') {
  const groups = buildNavForPerms(config, permissions, legacyRole);
  const allPages = groups.flatMap(g => g.items);
  if (preferredHome && allPages.some(p => p.path === preferredHome)) return preferredHome;
  return allPages[0]?.path || '/';
}

// ── Matrix Editor Pure Helpers ──────────────────────────────────────────────

export function hasGrant(grants, resource, action) {
  return (grants || []).some(g => g.resource === resource && g.action === action);
}

export function getResourceScope(grants, resource) {
  return (grants || []).find(g => g.resource === resource)?.scope || 'all';
}

export function toggleGrant(grants, resource, action, on, availableActions) {
  const scope = getResourceScope(grants, resource);
  const others = (grants || []).filter(g => g.resource !== resource);
  const mine = new Set((grants || []).filter(g => g.resource === resource).map(g => g.action));
  if (on) {
    mine.add(action);
    if (availableActions.includes('view')) mine.add('view');
  } else if (action === 'view') {
    mine.clear();
  } else {
    mine.delete(action);
  }
  return [...others, ...availableActions.filter(a => mine.has(a)).map(a => ({ resource, action: a, scope }))];
}

export function setAllActions(grants, resource, availableActions, on) {
  const scope = getResourceScope(grants, resource);
  const others = (grants || []).filter(g => g.resource !== resource);
  return on ? [...others, ...availableActions.map(a => ({ resource, action: a, scope }))] : others;
}

export function setScope(grants, resource, scope) {
  return (grants || []).map(g => (g.resource === resource ? { ...g, scope } : g));
}

export function setFieldRule(rules, resource, field, access) {
  const rest = (rules || []).filter(r => !(r.resource === resource && r.field === field));
  return access === 'write' ? rest : [...rest, { resource, field, access }];
}

export function fieldRuleOf(rules, resource, field) {
  return (rules || []).find(r => r.resource === resource && r.field === field)?.access || 'write';
}

export function slugify(name) {
  const s = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!s) return `role_${Date.now().toString().slice(-4)}`;
  return /^[a-z]/.test(s) ? s : `role_${s}`.slice(0, 40);
}

export function canGrantRole(actorPerms, roleDef) {
  if (actorPerms?.superuser) return { ok: true };
  if (roleDef?.superuser) return { ok: false, reason: 'لا يمكن منح صلاحيات المدير الكاملة' };
  for (const gr of roleDef?.grants || []) {
    const mine = scopeOf(actorPerms, gr.resource, gr.action);
    if (!mine || (SCOPE_RANK[mine] || 0) < (SCOPE_RANK[gr.scope || 'all'] || 0)) {
      return { ok: false, reason: `لا تملك الصلاحية ${gr.resource}:${gr.action} لتمنحها` };
    }
  }
  return { ok: true };
}
