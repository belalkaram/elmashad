import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COPIES, normalizePrinting, PRINT_DEFAULTS, rollPage, TEXT_SIZES } from '../core/printing.mjs';

test('Print settings: missing or broken saved values fall back, copies stay in range', () => {
  assert.deepEqual(normalizePrinting(undefined), PRINT_DEFAULTS);
  const p = normalizePrinting({
    receipt: { copies: 3, width: 58, logo: true, footer: '', margin: 99, textSize: 'huge' },
    kitchen: { copies: 0, width: 200, notes: 'no', auto: true },
    a4: { copies: 40 },
  });
  assert.equal(p.receipt.copies, 3);
  assert.equal(p.receipt.width, 58);
  assert.equal(p.receipt.logo, true);
  assert.equal(p.receipt.footer, ''); // an emptied line stays empty
  assert.equal(p.receipt.margin, 8);
  assert.equal(p.receipt.textSize, 'normal');
  assert.equal(p.kitchen.copies, 1);
  assert.equal(p.kitchen.width, 80);
  assert.equal(p.kitchen.notes, true);
  assert.equal(p.kitchen.auto, true);
  assert.equal(p.a4.copies, MAX_COPIES);
});

test('Roll page: the layout follows the roll, and larger text means a narrower layout', () => {
  assert.deepEqual(rollPage({ widthMm: 80, marginMm: 3, textScale: 1 }), { width: 302, padding: 11 });
  assert.equal(rollPage({ widthMm: 58, marginMm: 3, textScale: 1 }).width, 219);
  assert.ok(rollPage({ widthMm: 80, marginMm: 3, textScale: TEXT_SIZES.large }).width < 302);
});
