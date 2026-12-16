const { query, withTransaction, useSQLite } = require('../db');
const { ensureColumns } = require('../columns');
const { ensureD3Schema } = require('./d3Schema');

let readyPromise = null;

async function ensureD4Schema() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await ensureD3Schema();
      await ensureColumns('stock_movements', {
        delta: 'DECIMAL(14,4)',
        unit_cost: 'DECIMAL(14,4) DEFAULT 0',
        reference_id: 'VARCHAR(100)',
        user_id: 'VARCHAR(100)',
        created_at: 'TIMESTAMPTZ',
      });
      await ensureColumns('purchases', {
        status: "VARCHAR(20) DEFAULT 'completed'",
        void_reason: 'TEXT',
        voided_at: 'TIMESTAMPTZ',
        voided_by: 'VARCHAR(100)',
      });
      if (!useSQLite) {
        await query('ALTER TABLE inventory_items ALTER COLUMN cost_per_unit TYPE DECIMAL(14,4)').catch(() => {});
        await query('ALTER TABLE stock_movements ALTER COLUMN quantity TYPE DECIMAL(14,4)').catch(() => {});
      }
      await migrateD4OpeningMovements();
    })().catch(err => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

async function migrateD4OpeningMovements() {
  await withTransaction(async tx => {
    await tx.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        key VARCHAR(60) PRIMARY KEY,
        applied_at TIMESTAMPTZ,
        meta TEXT
      )
    `);
    const doneRes = await tx.query("SELECT 1 FROM schema_migrations WHERE key='d4_opening'");
    if (doneRes.rows.length > 0) return;

    const sRes = await tx.query('SELECT data FROM app_settings WHERE id=1');
    const raw = sRes.rows[0]?.data;
    const settings = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
    if (settings.d4Migrated === true) {
      await tx.query(
        "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('d4_opening', $1, '{}') ON CONFLICT (key) DO NOTHING",
        [new Date().toISOString()]
      );
      return;
    }

    // Backfill delta on any legacy stock_movements where delta IS NULL
    await tx.query('UPDATE stock_movements SET delta = quantity WHERE delta IS NULL');

    const { rows: items } = await tx.query('SELECT * FROM inventory_items ORDER BY id');
    const dateStr = new Date().toISOString().slice(0, 10);
    for (const item of items) {
      const wq = typeof item.warehouse_quantities === 'string'
        ? JSON.parse(item.warehouse_quantities || '{}')
        : (item.warehouse_quantities || {});
      const unitCost = parseFloat(item.cost_per_unit || 0);
      for (const [whId, rawQty] of Object.entries(wq)) {
        const qty = Number(rawQty || 0);
        const existing = await tx.query(
          'SELECT COUNT(*) AS count FROM stock_movements WHERE item_id=$1 AND warehouse_id=$2',
          [item.id, whId]
        );
        if (Number(existing.rows[0]?.count || 0) === 0 && qty !== 0) {
          await tx.query(
            `INSERT INTO stock_movements (id, item_id, warehouse_id, type, quantity, delta, unit_cost, date, notes)
             VALUES ($1,$2,$3,'opening',$4,$4,$5,$6,'رصيد افتتاحي')`,
            [`sm-open-${item.id}-${whId}`, item.id, whId, qty, unitCost, dateStr]
          );
        }
      }
    }

    settings.d4Migrated = true;
    await tx.query(
      "INSERT INTO schema_migrations (key, applied_at, meta) VALUES ('d4_opening', $1, '{}') ON CONFLICT (key) DO NOTHING",
      [new Date().toISOString()]
    );
    await tx.query(
      'INSERT INTO app_settings (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data=$1, updated_at=NOW()',
      [JSON.stringify(settings)]
    );
  });
}

module.exports = { ensureD4Schema };
