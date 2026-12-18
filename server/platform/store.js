// Persistence for the super admin area: store configuration, admins, sessions and the audit trail.
// Kept in its own tables so the cafe's own settings screen can never overwrite it.
const crypto = require('crypto');
const { query } = require('../db');

const loadCore = () => import('../../core/modules.mjs');

const TABLES = [
  `CREATE TABLE IF NOT EXISTS platform_config (
    id INTEGER PRIMARY KEY,
    data JSONB NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS platform_admins (
    id VARCHAR(60) PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS platform_sessions (
    token_hash VARCHAR(64) PRIMARY KEY,
    admin_id VARCHAR(60) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS platform_audit (
    id VARCHAR(60) PRIMARY KEY,
    admin_name VARCHAR(254),
    action VARCHAR(60) NOT NULL,
    details JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`,
];

// Created on first use: the serverless deployment never runs the start-up schema step.
let ready = null;
function ensureSchema() {
  ready ??= (async () => {
    for (const ddl of TABLES) await query(ddl);
    let initialConfig = '{}';
    if (process.env.NODE_ENV === 'test' && process.env.TEST_PLATFORM_MODULES) {
      const mods = JSON.parse(process.env.TEST_PLATFORM_MODULES);
      const overrides = {};
      for (const [k, v] of Object.entries(mods)) {
        overrides[k.includes(':') ? k : `module:${k}`] = Boolean(v);
      }
      initialConfig = JSON.stringify({ overrides });
    }
    await query('INSERT INTO platform_config (id, data) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [initialConfig]);
    if (process.env.NODE_ENV === 'test' && process.env.TEST_SUPER_ADMIN_EMAIL && process.env.TEST_SUPER_ADMIN_PASSWORD) {
      const { hashPassword } = require('../lib/authCore');
      const email = String(process.env.TEST_SUPER_ADMIN_EMAIL).trim().toLowerCase();
      const hash = await hashPassword(process.env.TEST_SUPER_ADMIN_PASSWORD);
      await query(
        'INSERT INTO platform_admins (id, email, name, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING',
        ['sa-test-1', email, 'Test Super', hash]
      );
    }
  })().catch(err => { ready = null; throw err; });
  return ready;
}

// ── Configuration ────────────────────────────────────────
const CACHE_MS = 5000;
let cache = null;

async function readConfig({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  await ensureSchema();
  const { DEFAULT_CONFIG } = await loadCore();
  const { rows } = await query('SELECT data, version FROM platform_config WHERE id=1');
  const value = { config: { ...DEFAULT_CONFIG, ...rows[0].data }, version: rows[0].version };
  cache = { at: Date.now(), value };
  return value;
}

/** Saves only if nobody else saved since `version`; returns null on a conflict. */
async function writeConfig(config, version) {
  const { rows } = await query(
    'UPDATE platform_config SET data=$1, version=version+1, updated_at=NOW() WHERE id=1 AND version=$2 RETURNING version',
    [JSON.stringify(config), version],
  );
  cache = null;
  return rows.length ? { config, version: rows[0].version } : null;
}

// ── Audit ────────────────────────────────────────────────
async function audit(adminName, action, details = {}) {
  await query('INSERT INTO platform_audit (id, admin_name, action, details) VALUES ($1,$2,$3,$4)',
    [crypto.randomUUID(), adminName, action, JSON.stringify(details)]);
}

module.exports = { loadCore, ensureSchema, readConfig, writeConfig, audit };
