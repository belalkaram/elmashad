const { query, withTransaction } = require('../db');
const { ensureColumns } = require('../columns');
const { ensureRequestLog } = require('./idempotency');
const { businessDate } = require('../../core/businessDate.mjs');

let readyPromise = null;

async function migrateLegacyOpenShifts() {
  await withTransaction(async tx => {
    const done = await tx.query("SELECT 1 FROM schema_migrations WHERE key='d3_legacy_open_shifts'");
    if (done.rows.length > 0) return;
    const { rows: users } = await tx.query('SELECT id, username, name, employee_id FROM app_users');
    if (users.length > 0) {
      const userIds = new Set(users.map(u => u.id));
      const { rows: openShifts } = await tx.query("SELECT id, user_id, user_name FROM shifts WHERE status='open'");
      for (const sh of openShifts) {
        if (sh.user_id && userIds.has(sh.user_id)) continue;
        const raw = String(sh.user_id || sh.user_name || '').trim().toLowerCase();
        const match = users.find(u =>
          String(u.username || '').toLowerCase() === raw ||
          String(u.name || '').toLowerCase() === raw ||
          String(u.employee_id || '').toLowerCase() === raw
        );
        const targetId = match ? match.id : (userIds.has('usr-owner') ? 'usr-owner' : null);
        if (!targetId) continue;
        const conflict = await tx.query("SELECT id FROM shifts WHERE user_id=$1 AND status='open' AND id<>$2", [targetId, sh.id]);
        if (conflict.rows.length === 0) {
          await tx.query('UPDATE shifts SET user_id=$2 WHERE id=$1', [sh.id, targetId]);
        }
      }
    }
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('d3_legacy_open_shifts', $1, '{}') ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString()]
    );
  });
}

async function migrateDineInOrderType() {
  await withTransaction(async tx => {
    const done = await tx.query("SELECT 1 FROM schema_migrations WHERE key='unify_dine_in_order_type'");
    if (done.rows.length > 0) return;
    await tx.query("UPDATE orders SET type='dine-in' WHERE type='dine_in'");
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('unify_dine_in_order_type', $1, '{}') ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString()]
    );
  });
}

async function migrateTableTabLineIds() {
  await ensureColumns('tables', { tab: 'JSONB' });
  await withTransaction(async tx => {
    const done = await tx.query("SELECT 1 FROM schema_migrations WHERE key='table_tab_line_ids'");
    if (done.rows.length > 0) return;
    const { rows } = await tx.query('SELECT id, tab FROM tables WHERE tab IS NOT NULL');
    for (const row of rows) {
      let tab = row.tab;
      if (typeof tab === 'string') {
        try { tab = JSON.parse(tab); } catch { tab = null; }
      }
      if (!tab || !Array.isArray(tab.batches)) continue;
      let changed = false;
      const used = new Set();
      for (let bi = 0; bi < tab.batches.length; bi++) {
        const b = tab.batches[bi];
        if (!b || !Array.isArray(b.lines)) continue;
        const batchId = b.id || `b-${bi}`;
        for (let li = 0; li < b.lines.length; li++) {
          const l = b.lines[li];
          if (!l || typeof l !== 'object') continue;
          if (!l.lineId || typeof l.lineId !== 'string' || used.has(l.lineId)) {
            let candidate = `${batchId}:${li}`;
            let suffix = 0;
            while (used.has(candidate)) {
              suffix += 1;
              candidate = `${batchId}:${li}:${suffix}`;
            }
            l.lineId = candidate;
            changed = true;
          }
          used.add(l.lineId);
        }
      }
      if (changed) {
        await tx.query('UPDATE tables SET tab=$2, updated_at=NOW() WHERE id=$1', [row.id, JSON.stringify(tab)]);
      }
    }
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('table_tab_line_ids', $1, '{}') ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString()]
    );
  });
}

async function migrateBusinessDateCairo() {
  await withTransaction(async tx => {
    const done = await tx.query("SELECT 1 FROM schema_migrations WHERE key='business_date_cairo'");
    if (done.rows.length > 0) return;
    const { rows } = await tx.query('SELECT id, created_at, business_date FROM orders');
    for (const row of rows) {
      if (!row.created_at) continue;
      const bd = businessDate(row.created_at);
      if (row.business_date !== bd) {
        await tx.query('UPDATE orders SET business_date=$2 WHERE id=$1', [row.id, bd]);
      }
    }
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('business_date_cairo', $1, '{}') ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString()]
    );
  });
}

async function ensureD3Schema() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await ensureColumns('orders', {
        order_number: 'VARCHAR(64)',
        void_reason: 'TEXT',
        voided_at: 'TIMESTAMPTZ',
        voided_by: 'VARCHAR(100)',
        cost_total: 'DECIMAL(12,2) DEFAULT 0',
        business_date: 'VARCHAR(20)',
        source: "VARCHAR(30) DEFAULT 'pos'",
        kitchen_status: "VARCHAR(20) DEFAULT 'pending'",
        call_number: 'INTEGER',
        discount_reason: 'TEXT',
        updated_at: 'TIMESTAMPTZ',
      });
      await ensureColumns('menu_items', {
        barcode: 'VARCHAR(100)',
      });
      await ensureColumns('gaming_sessions', {
        tab: 'JSONB',
      });
      await ensureColumns('treasury_transactions', {
        account: "VARCHAR(20) DEFAULT 'cash'",
        shift_id: 'VARCHAR(100)',
        order_id: 'VARCHAR(100)',
        reversal_of: 'VARCHAR(100)',
        is_legacy: 'BOOLEAN DEFAULT FALSE',
        created_at: 'TIMESTAMPTZ',
      });
      await ensureColumns('shifts', {
        net_sales: 'DECIMAL(12,2) DEFAULT 0',
        variance: 'DECIMAL(12,2)',
        modified_after_close: 'BOOLEAN DEFAULT FALSE',
      });

      await query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_shifts_one_open_per_user
        ON shifts (user_id) WHERE status = 'open'
      `);

      await query(`
        CREATE INDEX IF NOT EXISTS idx_orders_created_at
        ON orders (created_at DESC)
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS cash_movements (
          id VARCHAR(100) PRIMARY KEY,
          shift_id VARCHAR(100) NOT NULL,
          kind VARCHAR(30) NOT NULL,
          amount DECIMAL(12,2) NOT NULL,
          reference_id VARCHAR(100),
          note TEXT,
          user_id VARCHAR(100),
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS party_ledger (
          id VARCHAR(100) PRIMARY KEY,
          party_type VARCHAR(20) NOT NULL,
          party_id VARCHAR(100) NOT NULL,
          kind VARCHAR(30) NOT NULL,
          amount DECIMAL(12,2) NOT NULL,
          balance_after DECIMAL(12,2) NOT NULL,
          reference_id VARCHAR(100),
          note TEXT,
          user_id VARCHAR(100),
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          key VARCHAR(60) PRIMARY KEY,
          applied_at TIMESTAMPTZ,
          meta TEXT
        )
      `);

      await migrateD3Legacy();
      await migrateQ3ZeroTaxService();
      await migrateDineInOrderType();
      await migrateLegacyOpenShifts();
      await migrateTableTabLineIds();
      await migrateBusinessDateCairo();
      await ensureRequestLog();
    })().catch(err => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

async function migrateQ3ZeroTaxService() {
  await withTransaction(async tx => {
    const done = await tx.query("SELECT 1 FROM schema_migrations WHERE key='q3_zero_tax_service'");
    if (done.rows.length > 0) return;
    const sRes = await tx.query('SELECT data FROM app_settings WHERE id=1');
    if (sRes.rows.length > 0) {
      const raw = sRes.rows[0]?.data;
      const settings = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
      settings.taxRate = 0;
      settings.serviceRate = 0;
      await tx.query(
        'INSERT INTO app_settings (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data=$1, updated_at=NOW()',
        [JSON.stringify(settings)]
      );
    }
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('q3_zero_tax_service', $1, '{}') ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString()]
    );
  });
}

async function migrateD3Legacy() {
  await withTransaction(async tx => {
    const doneRes = await tx.query("SELECT 1 FROM schema_migrations WHERE key='d3_legacy'");
    if (doneRes.rows.length > 0) return;

    const sRes = await tx.query('SELECT data FROM app_settings WHERE id=1');
    const rawSettings = sRes.rows[0]?.data;
    const settings = typeof rawSettings === 'string'
      ? JSON.parse(rawSettings || '{}')
      : (rawSettings || {});
    if (settings.d3Migrated === true) {
      await tx.query(
        "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('d3_legacy', $1, $2) ON CONFLICT (key) DO NOTHING",
        [new Date().toISOString(), JSON.stringify(settings.legacyMoneyReport || {})]
      );
      return;
    }

    const ordersRes = await tx.query('SELECT id, payment_method, total, status FROM orders');
    const orderMap = new Map(ordersRes.rows.map(o => [o.id, o]));

    const trRes = await tx.query('SELECT id, reference_id, account, order_id, is_legacy FROM treasury_transactions');
    for (const tr of trRes.rows) {
      if (!tr.reference_id) continue;
      const ord = orderMap.get(tr.reference_id);
      if (!ord) continue;
      const pm = String(ord.payment_method || '').toLowerCase();
      const account = pm === 'instapay' || pm === 'card' ? 'instapay' : 'cash';
      const isLegacyCredit = pm === 'credit';
      await tx.query(
        'UPDATE treasury_transactions SET account=$2, order_id=$3, is_legacy=$4 WHERE id=$1',
        [tr.id, account, ord.id, isLegacyCredit]
      );
    }

    const custRes = await tx.query('SELECT id, balance FROM customers');
    for (const c of custRes.rows) {
      const bal = parseFloat(c.balance || 0);
      if (bal === 0) continue;
      const existing = await tx.query(
        "SELECT COUNT(*) AS count FROM party_ledger WHERE party_type='customer' AND party_id=$1",
        [c.id]
      );
      if (Number(existing.rows[0]?.count || 0) === 0) {
        await tx.query(
          `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, note)
           VALUES ($1,'customer',$2,'opening',$3,$4,'رصيد افتتاحي')`,
          [`pl-open-cust-${c.id}`, c.id, bal, bal]
        );
      }
    }

    const supRes = await tx.query('SELECT id, balance FROM suppliers');
    for (const s of supRes.rows) {
      const bal = parseFloat(s.balance || 0);
      if (bal === 0) continue;
      const existing = await tx.query(
        "SELECT COUNT(*) AS count FROM party_ledger WHERE party_type='supplier' AND party_id=$1",
        [s.id]
      );
      if (Number(existing.rows[0]?.count || 0) === 0) {
        await tx.query(
          `INSERT INTO party_ledger (id, party_type, party_id, kind, amount, balance_after, note)
           VALUES ($1,'supplier',$2,'opening',$3,$4,'رصيد افتتاحي')`,
          [`pl-open-sup-${s.id}`, s.id, bal, bal]
        );
      }
    }

    const legacyCreditOrders = ordersRes.rows
      .filter(o => String(o.payment_method || '').toLowerCase() === 'credit')
      .map(o => o.id);
    const gamingSessionsRes = await tx.query('SELECT id, total_amount, payment_method FROM gaming_sessions');
    const suspiciousGaming = gamingSessionsRes.rows
      .filter(g => g.payment_method === 'card' || Number(g.total_amount || 0) < 0)
      .map(g => g.id);

    settings.d3Migrated = true;
    settings.legacyMoneyReport = {
      migratedAt: new Date().toISOString(),
      legacyCreditOrderIds: legacyCreditOrders,
      suspiciousGamingSessionIds: suspiciousGaming,
    };
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('d3_legacy', $1, $2) ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString(), JSON.stringify(settings.legacyMoneyReport || {})]
    );
    await tx.query(
      'INSERT INTO app_settings (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data=$1, updated_at=NOW()',
      [JSON.stringify(settings)]
    );
  });
}

module.exports = { ensureD3Schema };
