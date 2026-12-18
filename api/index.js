// Vercel entry. TEMPORARY diagnostics: GET /api/_diag reports why the function fails to start
// (no secrets are returned, only a yes/no for the database variable). Remove once deployment works.
let app = null;
let loadError = null;
try {
  app = require('../server/index.js');
} catch (err) {
  loadError = err;
  console.error('API failed to load:', err);
}

module.exports = (req, res) => {
  if (req.url && req.url.split('?')[0] === '/api/_diag') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({
      node: process.version,
      vercel: process.env.VERCEL === '1',
      hasDatabaseUrl: !!(process.env.DATABASE_URL || process.env.NEON_DATABASE_URL),
      loaded: !loadError,
      loadError: loadError ? String(loadError.message).split('\n')[0].slice(0, 300) : null,
    }));
  }
  if (loadError) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ ok: false, error: 'API failed to start', detail: String(loadError.message).split('\n')[0].slice(0, 300) }));
  }
  return app(req, res);
};
