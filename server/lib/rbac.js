const { HttpError } = require('./authCore');
const { resolveSessionUser } = require('./userAuth');
const { can } = require('../../core/permissions.mjs');

const PUBLIC_PATHS = [
  { method: 'GET', path: '/health' },
  { method: 'GET', path: '/features' },
  { method: 'POST', path: '/auth/login' },
  { method: 'POST', path: '/auth/logout' },
  { method: 'POST', path: '/push/ack' }, // carries its own one-off token
];

function isPublicApiRequest(req) {
  const p = req.path || '';
  if (p === '/platform' || p.startsWith('/platform/')) return true;
  if (p === '/public' || p.startsWith('/public/')) return true;
  return PUBLIC_PATHS.some(r => r.method === req.method && r.path === p);
}

async function requireUser(req, res, next) {
  if (isPublicApiRequest(req)) return next();
  // Sub-request made by /api/batch: the parent request already resolved the session.
  if (req._batchUser) { req.user = req._batchUser; return next(); }
  try {
    const user = await resolveSessionUser(req, res);
    if (!user) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'يجب تسجيل الدخول أولاً');
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

const CASHIER_ALLOWLIST = [
  { methods: ['GET'], pattern: /^\/auth\/me$/ },
  { methods: ['PUT', 'POST'], pattern: /^\/auth\/password$/ },
  { methods: ['GET'], pattern: /^\/sync\/pull$/ },
  { methods: ['GET'], pattern: /^\/loyalty\/(rules|settings)$/ },
  { methods: ['POST'], pattern: /^\/loyalty\/quote$/ },
  { methods: ['GET'], pattern: /^\/(categories|menu|tables|customers|shifts|orders|customer-orders|gaming|devices|notifications|settings|inventory)(\/|$)/ },
  { methods: ['PUT'], pattern: /^\/menu\/[^/]+\/availability$/ },
  { methods: ['POST'], pattern: /^\/sales$/ },
  { methods: ['POST'], pattern: /^\/shifts\/(open|[^/]+\/close)$/ },
  { methods: ['POST'], pattern: /^\/cash\/expense$/ },
  { methods: ['POST', 'PUT'], pattern: /^\/customers(\/|$)/ },
  { methods: ['POST', 'PUT'], pattern: /^\/tables(\/|$)/ },
  { methods: ['POST', 'PUT'], pattern: /^\/gaming\/sessions(\/|$)/ },
  { methods: ['POST'], pattern: /^\/devices\/register$/ },
  { methods: ['POST', 'PUT'], pattern: /^\/customer-orders(\/|$)/ },
  { methods: ['POST', 'PUT', 'DELETE'], pattern: /^\/notifications(\/|$)/ },
  { methods: ['GET', 'POST', 'DELETE'], pattern: /^\/push\/(?!team$)/ },
  { methods: ['PUT'], pattern: /^\/orders\/[^/]+\/kitchen-status$/ },
];

// Admin-only routes even if prefix overlaps with cashier allowlist
const CASHIER_DENYLIST = [
  /^\/sales\/[^/]+\/void$/,
  /^\/sales\/[^/]+\/payment-method$/,
  /^\/tables\/[^/]+\/void-line$/,
  /^\/customers\/[^/]+\/points\/adjust$/,
  /^\/audit-logs(\/|$)/,
];

function isCashierAllowed(method, path) {
  if (CASHIER_DENYLIST.some(re => re.test(path))) return false;
  return CASHIER_ALLOWLIST.some(rule => rule.methods.includes(method) && rule.pattern.test(path));
}

function isRouteAllowedForPermissions(perms, method, path) {
  if (!perms) return false;
  if (perms.superuser) return true;
  const p = path || '';
  const m = String(method || 'GET').toUpperCase();

  // Always allowed for any authenticated session
  if (/^\/auth\/me$/.test(p) && m === 'GET') return true;
  if (/^\/auth\/password$/.test(p) && (m === 'PUT' || m === 'POST')) return true;
  if (/^\/sync\/pull$/.test(p) && m === 'GET') return true;
  if (/^\/devices\/register$/.test(p) && m === 'POST') return true;
  if (/^\/devices(\/|$)/.test(p) && m === 'GET') return true;
  if (/^\/notifications(\/|$)/.test(p) && ['GET', 'POST', 'PUT', 'DELETE'].includes(m)) return true;
  if (/^\/push\/team$/.test(p)) return can(perms, 'users', 'view');
  if (/^\/push\//.test(p)) return true; // every user manages their own devices
  if (/^\/settings(\/|$)/.test(p) && m === 'GET') return true;

  if (/^\/roles(\/|$)/.test(p)) {
    return m === 'GET' ? can(perms, 'users', 'view') : can(perms, 'users', 'manage');
  }
  if (/^\/audit-logs(\/|$)/.test(p)) return can(perms, 'audit_log', 'view');
  if (/^\/(employees|attendance|loans)(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'employees', 'view');
    if (m === 'POST') return can(perms, 'employees', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'employees', 'update');
    if (m === 'DELETE') return can(perms, 'employees', 'delete');
  }
  if (/^\/treasury(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'treasury', 'view');
    if (m === 'POST') return can(perms, 'treasury', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'treasury', 'update');
    if (m === 'DELETE') return can(perms, 'treasury', 'delete');
  }
  if (/^\/cash\/expense$/.test(p)) return can(perms, 'shifts', 'create') || can(perms, 'treasury', 'create');
  if (/^\/reports(\/|$)/.test(p)) return can(perms, 'reports', 'view') || can(perms, 'dashboard', 'view');
  if (/^\/sales\/[^/]+\/void$/.test(p)) return can(perms, 'sales_invoices', 'void');
  if (/^\/sales\/[^/]+\/payment-method$/.test(p)) return can(perms, 'sales_invoices', 'update');
  if (/^\/sales(\/|$)/.test(p)) return m === 'GET' ? can(perms, 'sales_invoices', 'view') : can(perms, 'pos', 'create');
  if (/^\/orders\/[^/]+\/kitchen-status$/.test(p)) return can(perms, 'kitchen', 'update');
  if (/^\/orders(\/|$)/.test(p)) {
    return can(perms, 'sales_invoices', 'view') || can(perms, 'kitchen', 'view') || can(perms, 'pos', 'view');
  }
  if (/^\/shifts(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'shifts', 'view') || can(perms, 'pos', 'view');
    return can(perms, 'shifts', 'create') || can(perms, 'shifts', 'manage') || can(perms, 'pos', 'create');
  }
  if (/^\/tables\/[^/]+\/void-line$/.test(p)) return can(perms, 'tables', 'void');
  if (/^\/tables(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'tables', 'view') || can(perms, 'pos', 'view');
    if (m === 'DELETE') return can(perms, 'tables', 'delete');
    if (m === 'POST' && (/^\/tables$/.test(p) || /^\/tables\/floors$/.test(p))) return can(perms, 'tables', 'create');
    return can(perms, 'tables', 'update') || can(perms, 'tables', 'create');
  }
  if (/^\/customer-orders(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'pos', 'view') || can(perms, 'tables', 'view') || can(perms, 'kitchen', 'view');
    return can(perms, 'pos', 'create') || can(perms, 'tables', 'update');
  }
  if (/^\/categories(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'categories', 'view') || can(perms, 'menu', 'view') || can(perms, 'pos', 'view') || can(perms, 'kitchen', 'view');
    if (m === 'POST') return can(perms, 'categories', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'categories', 'update');
    if (m === 'DELETE') return can(perms, 'categories', 'delete');
  }
  if (/^\/menu\/[^/]+\/availability$/.test(p)) return can(perms, 'pos', 'create') || can(perms, 'menu', 'update');
  if (/^\/menu(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'menu', 'view') || can(perms, 'pos', 'view') || can(perms, 'kitchen', 'view') || can(perms, 'tables', 'view');
    if (m === 'POST') return can(perms, 'menu', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'menu', 'update');
    if (m === 'DELETE') return can(perms, 'menu', 'delete');
  }
  if (/^\/customers\/[^/]+\/points\/adjust$/.test(p)) return can(perms, 'loyalty', 'manage');
  if (/^\/customers\/[^/]+\/collect$/.test(p)) return can(perms, 'customers', 'approve');
  if (/^\/customers(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'customers', 'view') || can(perms, 'pos', 'view');
    if (m === 'POST') return can(perms, 'customers', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'customers', 'update');
    if (m === 'DELETE') return can(perms, 'customers', 'delete');
  }
  if (/^\/loyalty\/(rules|settings)$/.test(p) && m === 'GET') return can(perms, 'loyalty', 'view') || can(perms, 'pos', 'view');
  if (/^\/loyalty\/quote$/.test(p) && m === 'POST') return can(perms, 'loyalty', 'view') || can(perms, 'pos', 'view');
  if (/^\/loyalty\/rules(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'loyalty', 'view');
    if (m === 'POST') return can(perms, 'loyalty', 'create') || can(perms, 'loyalty', 'manage');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'loyalty', 'update') || can(perms, 'loyalty', 'manage');
    if (m === 'DELETE') return can(perms, 'loyalty', 'delete') || can(perms, 'loyalty', 'manage');
  }
  if (/^\/loyalty(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'loyalty', 'view');
    return can(perms, 'loyalty', 'manage') || can(perms, 'loyalty', 'create') || can(perms, 'loyalty', 'update') || can(perms, 'loyalty', 'delete');
  }
  if (/^\/suppliers\/[^/]+\/pay$/.test(p)) return can(perms, 'suppliers', 'approve');
  if (/^\/suppliers(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'suppliers', 'view') || can(perms, 'purchases', 'view');
    if (m === 'POST') return can(perms, 'suppliers', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'suppliers', 'update');
    if (m === 'DELETE') return can(perms, 'suppliers', 'delete');
  }
  if (/^\/purchases\/[^/]+\/void$/.test(p)) return can(perms, 'purchases', 'void');
  if (/^\/purchases(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'purchases', 'view');
    if (m === 'POST') return can(perms, 'purchases', 'create');
  }
  if (/^\/inventory(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'inventory', 'view') || can(perms, 'stock_movements', 'view') || can(perms, 'purchases', 'view') || can(perms, 'kitchen', 'view');
    if (m === 'POST') return can(perms, 'inventory', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'inventory', 'update');
    if (m === 'DELETE') return can(perms, 'inventory', 'delete');
  }
  if (/^\/stock-movements(\/|$)/.test(p) && m === 'GET') return can(perms, 'stock_movements', 'view') || can(perms, 'inventory', 'view');
  if (/^\/stock(\/|$)/.test(p)) return can(perms, 'inventory', 'manage');
  if (/^\/warehouses(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'warehouses', 'view') || can(perms, 'inventory', 'view') || can(perms, 'purchases', 'view');
    if (m === 'POST') return can(perms, 'warehouses', 'create');
    if (m === 'PUT' || m === 'PATCH') return can(perms, 'warehouses', 'update');
    if (m === 'DELETE') return can(perms, 'warehouses', 'delete');
  }
  if (/^\/gaming\/sessions(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'gaming', 'view');
    return can(perms, 'gaming', 'create') || can(perms, 'gaming', 'update');
  }
  if (/^\/gaming(\/|$)/.test(p)) {
    if (m === 'GET') return can(perms, 'gaming', 'view');
    return can(perms, 'gaming', 'manage');
  }
  if (/^\/settings(\/|$)/.test(p)) return can(perms, 'settings', 'update');

  return false;
}

function enforceRbac(req, _res, next) {
  if (isPublicApiRequest(req)) return next();
  const user = req.user;
  if (!user) {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'يجب تسجيل الدخول أولاً'));
  }
  if (user.role === 'admin' || user.permissions?.superuser) return next();
  // /api/batch only fans out to GET endpoints; each of them is authorised on its own below.
  if (req.method === 'POST' && req.path === '/batch') return next();
  if (user.role === 'cashier' && !user.isCustomizedRole) {
    if (isCashierAllowed(req.method, req.path || '')) return next();
    return next(new HttpError(403, 'FORBIDDEN', 'غير مسموح بهذه العملية للكاشير'));
  }
  if (isRouteAllowedForPermissions(user.permissions, req.method, req.path || '')) {
    return next();
  }
  return next(new HttpError(403, 'FORBIDDEN', 'غير مصرح بهذه العملية لصلاحيات حسابك'));
}

module.exports = {
  requireUser,
  enforceRbac,
  isPublicApiRequest,
  isCashierAllowed,
  isRouteAllowedForPermissions,
};
