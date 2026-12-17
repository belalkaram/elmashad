const { query, withTransaction } = require('../db');
const { ensureColumns } = require('../columns');
const { ensureD4Schema } = require('./d4Schema');
const { normalizePhone, DEFAULT_LOYALTY_SETTINGS } = require('../../core/loyalty/engine.mjs');

let loyaltyReadyPromise = null;

async function ensureLoyaltySchema() {
  if (!loyaltyReadyPromise) {
    loyaltyReadyPromise = (async () => {
      await ensureD4Schema();

      await ensureColumns('customers', {
        points_balance: 'INTEGER DEFAULT 0',
        orders_count: 'INTEGER DEFAULT 0',
        total_spent: 'DECIMAL(12,2) DEFAULT 0',
        last_order_at: 'TIMESTAMPTZ',
        phone_normalized: 'VARCHAR(40)',
      });

      await ensureColumns('orders', {
        loyalty_discount: 'DECIMAL(12,2) DEFAULT 0',
        points_redeemed: 'INTEGER DEFAULT 0',
        points_redeem_value: 'DECIMAL(12,2) DEFAULT 0',
        points_earned: 'INTEGER DEFAULT 0',
        loyalty_applied: 'JSONB',
        loyalty_mismatch: 'BOOLEAN DEFAULT FALSE',
      });

      await query(`
        CREATE TABLE IF NOT EXISTS customer_groups (
          id VARCHAR(100) PRIMARY KEY,
          name VARCHAR(120) NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS customer_group_members (
          group_id VARCHAR(100) NOT NULL,
          customer_id VARCHAR(100) NOT NULL,
          PRIMARY KEY (group_id, customer_id)
        )
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS loyalty_settings (
          id INTEGER PRIMARY KEY,
          earn_rate DECIMAL(10,2) DEFAULT 10,
          point_value DECIMAL(10,4) DEFAULT 0.5,
          min_redeem INTEGER DEFAULT 20,
          max_redeem_pct DECIMAL(5,2) DEFAULT 50,
          expire_months INTEGER DEFAULT 12,
          earn_sources JSONB,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS loyalty_rules (
          id VARCHAR(100) NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          name VARCHAR(200) NOT NULL,
          scope_type VARCHAR(30) NOT NULL DEFAULT 'all',
          scope_ids JSONB,
          condition_type VARCHAR(30) NOT NULL DEFAULT 'none',
          condition_value DECIMAL(12,2) DEFAULT 0,
          reward_type VARCHAR(30) NOT NULL,
          reward_value DECIMAL(12,2) NOT NULL,
          max_discount DECIMAL(12,2) DEFAULT 0,
          sources JSONB,
          stackable BOOLEAN DEFAULT FALSE,
          priority INTEGER DEFAULT 0,
          starts_at TIMESTAMPTZ,
          ends_at TIMESTAMPTZ,
          active BOOLEAN DEFAULT TRUE,
          created_by VARCHAR(100),
          created_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (id, version)
        )
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS loyalty_ledger (
          id VARCHAR(100) PRIMARY KEY,
          customer_id VARCHAR(100) NOT NULL,
          sale_id VARCHAR(100),
          type VARCHAR(30) NOT NULL,
          points INTEGER NOT NULL,
          balance_after INTEGER NOT NULL,
          rule_id VARCHAR(100),
          rule_version INTEGER,
          reason TEXT,
          user_id VARCHAR(100),
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_ledger_sale_type
        ON loyalty_ledger (sale_id, type) WHERE sale_id IS NOT NULL
      `);

      // Seed default settings row if missing
      await query(
        `INSERT INTO loyalty_settings (id, earn_rate, point_value, min_redeem, max_redeem_pct, expire_months, earn_sources)
         VALUES (1, $1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          DEFAULT_LOYALTY_SETTINGS.earnRate,
          DEFAULT_LOYALTY_SETTINGS.pointValue,
          DEFAULT_LOYALTY_SETTINGS.minRedeem,
          DEFAULT_LOYALTY_SETTINGS.maxRedeemPct,
          DEFAULT_LOYALTY_SETTINGS.expireMonths,
          JSON.stringify(DEFAULT_LOYALTY_SETTINGS.earnSources),
        ]
      );

      // Once-only backfill of orders_count, total_spent, last_order_at, phone_normalized (L-Q11, L-Q12)
      await withTransaction(async tx => {
        const done = await tx.query("SELECT 1 FROM schema_migrations WHERE key='loyalty_v1_backfill'");
        if (done.rows.length > 0) return;

        const { rows: custs } = await tx.query('SELECT id, name, phone FROM customers');
        const phoneSeen = new Map();
        const duplicatePhones = [];

        for (const c of custs) {
          const norm = normalizePhone(c.phone);
          if (norm) {
            if (phoneSeen.has(norm)) {
              duplicatePhones.push({ phone: norm, customerIds: [phoneSeen.get(norm), c.id] });
            } else {
              phoneSeen.set(norm, c.id);
            }
          }
          const ordRes = await tx.query(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS spent, MAX(created_at) AS last_at FROM orders WHERE customer_id=$1 AND status='completed'",
            [c.id]
          );
          const cnt = Number(ordRes.rows[0]?.cnt || 0);
          const spent = Math.round(parseFloat(ordRes.rows[0]?.spent || 0) * 100) / 100;
          const lastAt = ordRes.rows[0]?.last_at || null;
          await tx.query(
            'UPDATE customers SET orders_count=$2, total_spent=$3, last_order_at=$4, phone_normalized=$5 WHERE id=$1',
            [c.id, cnt, spent, lastAt, norm || null]
          );
        }

        await tx.query(
          "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('loyalty_v1_backfill', $1, $2) ON CONFLICT (key) DO NOTHING",
          [new Date().toISOString(), JSON.stringify({ duplicatePhones })]
        );
      });
    })().catch(err => {
      loyaltyReadyPromise = null;
      throw err;
    });
  }
  return loyaltyReadyPromise;
}

module.exports = { ensureLoyaltySchema };
