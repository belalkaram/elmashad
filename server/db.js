const { Pool } = require('pg');
const path = require('path');
const os = require('os');
const { openSqlite, runQuery } = require('./sqlite');

let usePostgres = false;
let usePglite = false;
let useSQLite = false;
let pool = null;
let db = null;
let pglitePromise = null;
let pgliteMutex = Promise.resolve();

// Check if PostgreSQL credentials are available (Neon/URI or DATABASE_URL)
const hasValidPostgresConfig = !!(process.env.NEON_DATABASE_URL || process.env.DATABASE_URL);
const pgliteDataDir = !hasValidPostgresConfig && process.env.PGLITE_DATA_DIR
  ? String(process.env.PGLITE_DATA_DIR).trim()
  : '';

if (hasValidPostgresConfig) {
  // Use PostgreSQL when DATABASE_URL is properly configured
  usePostgres = true;
  pool = new Pool({
    connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 20000,
  });

  pool.on('error', (err) => {
    console.error('PostgreSQL pool error:', err);
  });

  console.log('🌐 PostgreSQL mode (Online)');
} else if (pgliteDataDir) {
  usePostgres = true;
  usePglite = true;
  pglitePromise = (async () => {
    const { PGlite } = await import('@electric-sql/pglite');
    const instance = pgliteDataDir === 'memory://'
      ? new PGlite()
      : new PGlite(path.resolve(pgliteDataDir));
    await instance.waitReady;
    return instance;
  })();
  console.log('🐘 PGlite mode (Test PostgreSQL)');
} else {
  // Use SQLite for local/offline mode
  useSQLite = true;
  // LOCAL_DB_PATH lets `npm run dev:local` keep its data inside the project (.data/).
  db = openSqlite(process.env.LOCAL_DB_PATH
    ? path.resolve(process.env.LOCAL_DB_PATH)
    : path.join(os.homedir(), '.elmashad', 'elmashad.db'));

  console.log('💾 SQLite mode (Offline - Local database)');
}

function enqueuePglite(fn) {
  const next = pgliteMutex.then(fn, fn);
  pgliteMutex = next.catch(() => {});
  return next;
}

async function runPgliteQuery(text, params = []) {
  const client = await pglitePromise;
  const res = await client.query(text, params);
  return {
    rows: res.rows || [],
    rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
  };
}

// Unified query interface
const query = async (text, params = []) => {
  if (usePglite) {
    return enqueuePglite(() => runPgliteQuery(text, params));
  }
  return usePostgres ? pool.query(text, params) : runQuery(db, text, params);
};

const getClient = () => {
  if (usePglite) {
    return Promise.resolve({
      query,
      release: () => {},
    });
  }
  if (usePostgres) {
    return pool.connect();
  }
  return Promise.resolve({
    query,
    release: () => {},
  });
};

module.exports = { query, getClient, pool, db, usePostgres, usePglite, useSQLite };
