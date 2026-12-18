import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const RUNNER_SOURCE = `
const assert = require('node:assert/strict');
const { query, withTransaction } = require('./server/db');
const { toPiasters, fromPiasters, addMoney, subMoney, mulMoney } = require('./server/lib/money');
const { withIdempotency } = require('./server/lib/idempotency');

(async () => {
  // Money integer math checks
  assert.equal(toPiasters(19.99), 1999);
  assert.equal(addMoney(0.1, 0.2), 0.3);
  assert.equal(subMoney(100, 33.33), 66.67);
  assert.equal(mulMoney(18.5, 3), 55.5);

  await query('CREATE TABLE IF NOT EXISTS tx_accounts (id VARCHAR(50) PRIMARY KEY, balance DECIMAL(12,2) DEFAULT 0)');
  await query('INSERT INTO tx_accounts (id, balance) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET balance = $2', ['acc-1', 0]);

  // H2 & H3: Idempotency replay (200) and conflict (409) with key-order independence
  const opId = 'op-tx-1';
  const r1 = await withTransaction(async tx => {
    return withIdempotency(tx, { id: opId, kind: 'deposit', payload: { a: 1, b: 2 } }, async () => {
      await tx.query('SELECT balance FROM tx_accounts WHERE id = $1 FOR UPDATE', ['acc-1']);
      await tx.query('UPDATE tx_accounts SET balance = balance + $1 WHERE id = $2', [10.5, 'acc-1']);
      return { credited: 10.5 };
    });
  });
  assert.equal(r1.replayed, false);
  assert.equal(r1.body.credited, 10.5);

  // H2 + H6: Replay with different key order -> replayed: true, balance stays 10.5
  const r2 = await withTransaction(async tx => {
    return withIdempotency(tx, { id: opId, kind: 'deposit', payload: { b: 2, a: 1 } }, async () => {
      await tx.query('UPDATE tx_accounts SET balance = balance + $1 WHERE id = $2', [10.5, 'acc-1']);
      return { credited: 10.5 };
    });
  });
  assert.equal(r2.replayed, true);
  assert.equal(r2.body.credited, 10.5);

  // H3: Same id, different payload -> 409 IDEMPOTENCY_CONFLICT
  await assert.rejects(
    () => withTransaction(tx => withIdempotency(tx, { id: opId, kind: 'deposit', payload: { a: 99, b: 2 } }, async () => ({ ok: true }))),
    err => err.status === 409 && err.code === 'IDEMPOTENCY_CONFLICT'
  );

  // H5: Failure in the middle rolls back all writes (including request_log)
  await assert.rejects(
    () => withTransaction(async tx => {
      await withIdempotency(tx, { id: 'op-tx-fail', kind: 'deposit', payload: { x: 1 } }, async () => {
        await tx.query('UPDATE tx_accounts SET balance = balance + $1 WHERE id = $2', [500, 'acc-1']);
        return { ok: true };
      });
      throw new Error('simulated mid-tx crash');
    }),
    /simulated mid-tx crash/
  );
  const afterRollback = await query('SELECT balance FROM tx_accounts WHERE id = $1', ['acc-1']);
  assert.equal(Number(afterRollback.rows[0].balance), 10.5);
  const logAfterRollback = await query('SELECT id FROM request_log WHERE id = $1', ['op-tx-fail']);
  assert.equal(logAfterRollback.rows.length, 0);

  // H4: 20 concurrent transactions adding 1.25 each = 25.00 -> total 35.50
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      withTransaction(async tx => {
        await tx.query('SELECT balance FROM tx_accounts WHERE id = $1 FOR UPDATE', ['acc-1']);
        await tx.query('UPDATE tx_accounts SET balance = balance + $1 WHERE id = $2', [1.25, 'acc-1']);
        await tx.query('INSERT INTO request_log (id, kind, payload_hash) VALUES ($1, $2, $3)', ['conc-' + i, 'conc', 'h']);
      })
    )
  );
  const afterConc = await query('SELECT balance FROM tx_accounts WHERE id = $1', ['acc-1']);
  assert.equal(Number(afterConc.rows[0].balance), 35.5);
  console.log('TX_GATE_OK');
})();
`;

for (const mode of ['sqlite', 'pglite']) {
  test(`[${mode}] Gate 1.1: withTransaction + withIdempotency pass H2, H3, H4, H5`, async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `elmashad-tx-${mode}-`));
    try {
      const env = {
        ...process.env,
        NEON_DATABASE_URL: '',
        DATABASE_URL: '',
        LOCAL_DB_PATH: mode === 'sqlite' ? path.join(tmpDir, 'tx.db') : '',
        PGLITE_DATA_DIR: mode === 'pglite' ? path.join(tmpDir, 'pg') : '',
        NODE_ENV: 'test',
      };
      const { stdout, stderr } = await execFileAsync(process.execPath, ['-e', RUNNER_SOURCE], {
        cwd: repoRoot,
        env,
      });
      assert.match(stdout, /TX_GATE_OK/, `stderr: ${stderr}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}
