// Adds columns to tables that already exist. Runs on first use, because the serverless
// deployment never runs the start-up schema step. Works on PostgreSQL and SQLite.
const { query } = require('./db');

const done = new Map();

function ensureColumns(table, columns) {
  if (!done.has(table)) {
    done.set(table, (async () => {
      for (const [name, type] of Object.entries(columns)) {
        const exists = () => query(`SELECT ${name} FROM ${table} LIMIT 1`);
        try {
          await exists();
        } catch {
          try {
            await query(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
          } catch {
            await exists(); // another instance may have added it a moment ago; otherwise report the failure
          }
        }
      }
    })().catch(err => { done.delete(table); throw err; }));
  }
  return done.get(table);
}

module.exports = { ensureColumns };
