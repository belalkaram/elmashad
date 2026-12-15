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
let sqliteMutex = Promise.resolve();

// Check if PostgreSQL credentials are available (Neon/URI or DATABASE_URL)
const hasValidPostgresConfig = !!(process.env.NEON_DATABASE_URL || process.env.DATABASE_URL);
const pgliteDataDir = !hasValidPostgresConfig && process.env.PGLITE_DATA_DIR
  ? String(process.env.PGLITE_DATA_DIR).trim()
  : '';

if (hasValidPostgresConfig) {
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
  useSQLite = true;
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

function enqueueSqlite(fn) {
  const next = sqliteMutex.then(fn, fn);
  sqliteMutex = next.catch(() => {});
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
  if (usePostgres) {
    return pool.query(text, params);
  }
  return enqueueSqlite(() => runQuery(db, text, params));
};

/**
 * Runs `fn({ query })` inside an ACID transaction on PostgreSQL, PGlite, or SQLite.
 * Serializes SQLite and PGlite queries so concurrent requests never interleave inside a tx.
 */
async function withTransaction(fn) {
  if (usePglite) {
    return enqueuePglite(async () => {
      await runPgliteQuery('BEGIN');
      try {
        const result = await fn({ query: runPgliteQuery });
        await runPgliteQuery('COMMIT');
        return result;
      } catch (err) {
        await runPgliteQuery('ROLLBACK').catch(() => {});
        throw err;
      }
    });
  }

  if (usePostgres) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn({ query: (text, params = []) => client.query(text, params) });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  return enqueueSqlite(async () => {
    runQuery(db, 'BEGIN IMMEDIATE');
    try {
      const result = await fn({
        query: async (text, params = []) => runQuery(db, text, params),
      });
      runQuery(db, 'COMMIT');
      return result;
    } catch (err) {
      try { runQuery(db, 'ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  });
}

module.exports = { query, withTransaction, pool, db, usePostgres, usePglite, useSQLite };
