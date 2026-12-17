const { HttpError } = require('./authCore');
const { resolveSessionUser } = require('./userAuth');

const PUBLIC_PATHS = [
  { method: 'GET', path: '/health' },
  { method: 'GET', path: '/features' },
  { method: 'POST', path: '/auth/login' },
  { method: 'POST', path: '/auth/logout' },
];

function isPublicApiRequest(req) {
  const p = req.path || '';
  if (p === '/platform' || p.startsWith('/platform/')) return true;
  if (p === '/public' || p.startsWith('/public/')) return true;
  return PUBLIC_PATHS.some(r => r.method === req.method && r.path === p);
}

async function requireUser(req, res, next) {
  if (isPublicApiRequest(req)) return next();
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
  { methods: ['POST'], pattern: /^\/sales$/ },
  { methods: ['POST'], pattern: /^\/shifts\/(open|[^/]+\/close)$/ },
  { methods: ['POST'], pattern: /^\/cash\/expense$/ },
  { methods: ['POST', 'PUT'], pattern: /^\/customers(\/|$)/ },
  { methods: ['POST', 'PUT'], pattern: /^\/tables(\/|$)/ },
  { methods: ['POST', 'PUT'], pattern: /^\/gaming\/sessions(\/|$)/ },
  { methods: ['POST'], pattern: /^\/devices\/register$/ },
  { methods: ['POST', 'PUT'], pattern: /^\/customer-orders(\/|$)/ },
  { methods: ['POST', 'PUT'], pattern: /^\/notifications(\/|$)/ },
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

function enforceRbac(req, _res, next) {
  if (isPublicApiRequest(req)) return next();
  const user = req.user;
  if (!user) {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'يجب تسجيل الدخول أولاً'));
  }
  if (user.role === 'admin') return next();
  if (user.role === 'cashier' && isCashierAllowed(req.method, req.path || '')) {
    return next();
  }
  return next(new HttpError(403, 'FORBIDDEN', 'غير مسموح بهذه العملية للكاشير'));
}

module.exports = {
  requireUser,
  enforceRbac,
  isPublicApiRequest,
  isCashierAllowed,
};
