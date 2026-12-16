import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

test('B1-R2-1: DataContext only shows full-screen loading on first load, and POS clears cart immediately after sale', () => {
  const dcSrc = fs.readFileSync(path.resolve('context/DataContext.tsx'), 'utf8');
  assert.match(dcSrc, /hasLoadedOnceRef/, 'DataContext must guard setIsLoading(true) with hasLoadedOnceRef');
  assert.match(dcSrc, /if\s*\(\s*!hasLoadedOnceRef\.current\s*\)\s*setIsLoading\(true\)/);

  const posSrc = fs.readFileSync(path.resolve('pages/POS.tsx'), 'utf8');
  const finalizeBlock = posSrc.slice(
    posSrc.indexOf('const finalizeOrder'),
    posSrc.indexOf('const startNewOrder')
  );
  const clearIdx = finalizeBlock.indexOf('clearCart()');
  const modalIdx = finalizeBlock.indexOf('setShowSuccessModal(true)');
  assert.ok(clearIdx > 0 && modalIdx > clearIdx, 'POS finalizeOrder must call clearCart() immediately before setShowSuccessModal(true)');
});
