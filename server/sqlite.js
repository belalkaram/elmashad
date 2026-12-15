// Local (SQLite) driver: runs the server's PostgreSQL statements on a file database.
// Used only when no PostgreSQL URL is configured, e.g. `npm run dev:local`.
const fs = require('fs');
const path = require('path');

const SQLITE_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

// better-sqlite3 when its native build is available, otherwise Node's built-in SQLite (Node 22.16+).
function openSqlite(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let handle;
  try {
    handle = new (require('better-sqlite3'))(file);
  } catch {
    handle = new (require('node:sqlite').DatabaseSync)(file);
  }
  handle.exec('PRAGMA journal_mode = WAL');
  handle.exec('PRAGMA foreign_keys = ON');
  return handle;
}

// Translate the PostgreSQL subset used by this server.
const toSqlite = text => text
  .replace(/\s+FOR\s+UPDATE(?:\s+OF\s+[\w.,\s]+)?/gi, '')
  .replace(/NOW\(\)\s*-\s*INTERVAL\s*'(\d+) (minutes?|hours?|days?)'/gi, "strftime('%Y-%m-%dT%H:%M:%fZ','now','-$1 $2')")
  .replace(/DEFAULT NOW\(\)/gi, `DEFAULT (${SQLITE_NOW})`)
  .replace(/NOW\(\)/gi, SQLITE_NOW)
  .replace(/COUNT\(\*\)(?!\s+AS\b)/gi, 'COUNT(*) AS count')
  .replace(/\$(\d+)/g, '@p$1');

const toSqliteValue = v => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
};

// Give rows the same JS types the pg driver returns for JSONB and BOOLEAN columns.
const fromSqliteRow = (row, columns) => {
  const out = { ...row };
  for (const c of columns) {
    const value = out[c.name];
    if (value === null || value === undefined) continue;
    const type = (c.type || '').toUpperCase();
    if (type === 'JSONB') out[c.name] = JSON.parse(value);
    else if (type === 'BOOLEAN') out[c.name] = Boolean(value);
  }
  return out;
};

function runQuery(db, text, params) {
  const stmt = db.prepare(toSqlite(text));
  const used = new Set([...text.matchAll(/\$(\d+)/g)].map(m => Number(m[1])));
  const bound = {};
  for (const n of used) bound[`p${n}`] = toSqliteValue(params[n - 1]);
  const args = used.size ? [bound] : [];

  // Statements without a result set (DDL, plain INSERT/UPDATE) have no columns.
  const columns = stmt.reader === false ? [] : stmt.columns();
  if (columns.length === 0) {
    const info = stmt.run(...args);
    return { rows: [], rowCount: Number(info.changes) };
  }
  const rows = stmt.all(...args).map(row => fromSqliteRow(row, columns));
  return { rows, rowCount: rows.length };
}

module.exports = { openSqlite, runQuery };
