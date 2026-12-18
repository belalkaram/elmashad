// Enforces the super admin's decisions on the cafe API: hiding a section in the UI is not enough.
const { loadCore, readConfig } = require('./store');

/** GET /api/features: what the cafe UI needs to build its sidebar and routes. */
async function publicFeatures(_req, res, next) {
  try {
    const { config, version } = await readConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ version, config });
  } catch (e) { next(e); }
}

/** Refuses writes while the store is closed, and writes that belong only to disabled sections. */
async function featureGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  try {
    const { storeState, effectiveFeatures, isWriteAllowed } = await loadCore();
    const { config } = await readConfig();
    if (!storeState(config).open) {
      return res.status(403).json({ ok: false, code: 'STORE_CLOSED', error: 'النظام موقوف حاليًا. تواصل مع مسؤول النظام.' });
    }
    if (!isWriteAllowed(effectiveFeatures(config), req.method, req.path, req.body)) {
      return res.status(403).json({ ok: false, code: 'FEATURE_DISABLED', error: 'القسم ده مقفول من إدارة النظام.' });
    }
    next();
  } catch (e) { next(e); }
}

module.exports = { publicFeatures, featureGuard };
