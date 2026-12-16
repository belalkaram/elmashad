const crypto = require('crypto');
const { query } = require('../db');

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

function hashPayload(payload) {
  const json = JSON.stringify(canonicalize(payload));
  return crypto.createHash('sha256').update(json).digest('hex');
}

const REQUEST_LOG_DDL = `
  CREATE TABLE IF NOT EXISTS request_log (
    id VARCHAR(120) PRIMARY KEY,
    kind VARCHAR(80) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    status_code INTEGER DEFAULT 200,
    response JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )
`;

let ensuredOutsideTx = false;
let ensurePromise = null;
async function ensureRequestLog() {
  if (ensuredOutsideTx) return;
  if (!ensurePromise) {
    ensurePromise = query(REQUEST_LOG_DDL)
      .then(() => {
        ensuredOutsideTx = true;
      })
      .catch((err) => {
        ensurePromise = null;
        throw err;
      });
  }
  return ensurePromise;
}

/**
 * Executes `run()` inside the caller's transaction `tx` and records the response
 * in `request_log`. Replaying the same `id` + `kind` + `payload` returns the stored
 * response without re-executing `run()`; a different payload or kind returns 409.
 */
async function withIdempotency(tx, { id, kind, payload }, run) {
  if (!id || typeof id !== 'string') {
    const err = new Error('معرّف العملية (id) مطلوب');
    err.status = 422;
    err.code = 'VALIDATION';
    err.fields = { id: 'id مطلوب' };
    throw err;
  }

  if (!ensuredOutsideTx) {
    // Fallback if caller did not call ensureRequestLog() before opening tx:
    // run on tx (avoiding db mutex deadlock) and do NOT set ensuredOutsideTx=true
    // so a rolled-back tx never leaves ensuredOutsideTx=true.
    await tx.query(REQUEST_LOG_DDL);
  }
  const payloadHash = hashPayload(payload);

  const reserved = await tx.query(
    `INSERT INTO request_log (id, kind, payload_hash, status_code, response)
     VALUES ($1, $2, $3, 0, NULL)
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [id, kind, payloadHash]
  );

  if (reserved.rows.length === 0) {
    const existing = await tx.query(
      'SELECT kind, payload_hash, status_code, response FROM request_log WHERE id = $1',
      [id]
    );
    const row = existing.rows[0];
    if (!row || row.kind !== kind || row.payload_hash !== payloadHash) {
      const err = new Error('تم إرسال نفس المعرّف ببيانات مختلفة');
      err.status = 409;
      err.code = 'IDEMPOTENCY_CONFLICT';
      throw err;
    }
    const resp = typeof row.response === 'string' ? JSON.parse(row.response) : row.response;
    return { status: Number(row.status_code || 200), body: resp, replayed: true };
  }

  const body = await run();
  const statusCode = 200;
  await tx.query(
    `UPDATE request_log SET status_code=$2, response=$3 WHERE id=$1`,
    [id, statusCode, JSON.stringify(body)]
  );
  return { status: statusCode, body, replayed: false };
}

module.exports = {
  canonicalize,
  hashPayload,
  ensureRequestLog,
  withIdempotency,
};
