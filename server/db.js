const { Pool } = require('pg');
const path = require('path');
const os = require('os');
const { openSqlite, runQuery } = require('./sqlite');

let usePostgres = false;
let useSQLite = false;
let pool = null;
let db = null;

// Check if PostgreSQL credentials are available (Neon/URI or DATABASE_URL)
const hasValidPostgresConfig = !!(process.env.NEON_DATABASE_URL || process.env.DATABASE_URL);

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
} else {
  // Use SQLite for local/offline mode
  useSQLite = true;
  // LOCAL_DB_PATH lets `npm run dev:local` keep its data inside the project (.data/).
  db = openSqlite(process.env.LOCAL_DB_PATH
    ? path.resolve(process.env.LOCAL_DB_PATH)
    : path.join(os.homedir(), '.elmashad', 'elmashad.db'));

  console.log('💾 SQLite mode (Offline - Local database)');
}

// Unified query interface
const query = async (text, params = []) =>
  usePostgres ? pool.query(text, params) : runQuery(db, text, params);

const getClient = () => {
  if (usePostgres) {
    return pool.connect();
  } else {
    return Promise.resolve({
      query,
      release: () => {}
    });
  }
};

module.exports = { query, getClient, pool, db, usePostgres, useSQLite };
