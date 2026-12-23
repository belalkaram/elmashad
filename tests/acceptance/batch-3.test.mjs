import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer } from '../helpers/server.mjs';
import { createLegacyFixtureDb } from '../fixtures/legacyDb.mjs';

test('Batch 3 (3.1) — index.html has no Tailwind CDN and no importmap; public/sw.js exists and never caches /api/', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.equal(/cdn\.tailwindcss\.com/.test(html), false, 'index.html must not load Tailwind from CDN');
  assert.equal(/type=["']importmap["']/.test(html), false, 'index.html must not contain importmap');

  const swPath = path.resolve('public/sw.js');
  assert.equal(fs.existsSync(swPath), true, 'public/sw.js must exist');
  const sw = fs.readFileSync(swPath, 'utf8');
  assert.match(sw, /\/api\//, 'Service worker must explicitly bypass /api/ requests');
});

test('Batch 3 (3.1) — QR route bundle is code-split and < 250KB gzipped', () => {
  const assetsDir = path.resolve('dist/assets');
  assert.equal(fs.existsSync(assetsDir), true, 'dist/assets must exist after vite build');
  const files = fs.readdirSync(assetsDir);
  const qrChunk = files.find(f => /CustomerOrder.*\.js$/i.test(f));
  assert.ok(qrChunk, `Expected a code-split CustomerOrder JS chunk in dist/assets, found: ${files.join(', ')}`);
  const buf = fs.readFileSync(path.join(assetsDir, qrChunk));
  const gzBytes = zlib.gzipSync(buf).length;
  assert.ok(gzBytes < 250 * 1024, `QR chunk gzipped size (${gzBytes} bytes) must be < 250KB`);
});

test('The QR menu loads without the rest of the app, < 80KB gzipped', () => {
  const assetsDir = path.resolve('dist/assets');
  const html = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');
  const entry = html.match(/<script type="module"[^>]*assets\/([^"]+)"/)[1];
  const menu = fs.readdirSync(assetsDir).find(f => /^QrMenu.*\.js$/.test(f));
  assert.ok(menu, 'the menu has its own file');
  const loaded = new Set();
  const load = file => {
    if (loaded.has(file)) return;
    loaded.add(file);
    const code = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    for (const [, dep] of code.matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) load(dep);
  };
  load(entry);
  load(menu);
  assert.ok(![...loaded].some(f => /^(main|CustomerOrder)/.test(f)), `the menu must not pull in the app: ${[...loaded]}`);
  const gz = [...loaded].reduce((sum, f) => sum + zlib.gzipSync(fs.readFileSync(path.join(assetsDir, f))).length, 0);
  assert.ok(gz < 80 * 1024, `${gz} bytes`);
});

test('[SQLite] Batch 3 (3.1) — 20,000 orders startup query (?days=30&limit=500) completes in < 3 seconds', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-20k-'));
  const seedPath = path.join(tmpDir, 'big20k.db');
  createLegacyFixtureDb(seedPath);
  const db = new DatabaseSync(seedPath);
  db.exec('BEGIN');
  const stmt = db.prepare(`
    INSERT INTO orders (id, items, subtotal, discount, tax, service_charge, total, payment_method, type, status, created_at, completed_at, shift_id, performed_by)
    VALUES (?, '[]', 20, 0, 0, 0, 20, 'cash', 'takeaway', 'completed', ?, ?, 'sh-old', '{}')
  `);
  const now = Date.now();
  for (let i = 0; i < 20000; i++) {
    // Spread across 180 days so ~3,300 are in last 30 days
    const ts = new Date(now - (i % 180) * 86400_000).toISOString();
    stmt.run(`ord-20k-${i}`, ts, ts);
  }
  db.exec('COMMIT');
  db.close();

  const srv = await startTestServer({ seedDbPath: seedPath });
  try {
    assert.equal((await srv.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'elmashad', password: 'LegacyAdmin!123' },
    })).status, 200);

    const t0 = Date.now();
    const res = await srv.request('/api/orders?days=30&limit=500&offset=0');
    const elapsed = Date.now() - t0;
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json));
    assert.ok(res.json.length <= 500 && res.json.length > 0, `Expected 1..500 paginated orders, got ${res.json.length}`);
    assert.ok(elapsed < 3000, `Expected < 3000ms for 20k orders query, took ${elapsed}ms`);
  } finally {
    await srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
