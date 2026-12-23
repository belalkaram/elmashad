import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { imagesToPdf, paginate } from '../core/pdf.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('PDF: offsets, page count and pictures are exact', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const page = { jpeg, pxWidth: 10, pxHeight: 20, width: 595.5, height: 841.5 };
  const bytes = imagesToPdf([page, page], 'فاتورة 12');
  const text = Buffer.from(bytes).toString('latin1'); // one character per byte
  assert.ok(text.startsWith('%PDF-1.4') && text.endsWith('%%EOF\n'));
  assert.match(text, /\/Count 2/);
  assert.ok(text.includes(Buffer.from(jpeg).toString('latin1')));

  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith('xref\n0 10\n', xref));
  const entries = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  assert.equal(entries.length, 9);
  entries.forEach((at, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, at), `object ${i + 1}`));

  const title = text.match(/\/Title <FEFF([0-9a-f]*)>/)[1];
  assert.equal(title.match(/.{4}/g).map(h => String.fromCharCode(parseInt(h, 16))).join(''), 'فاتورة 12');
});

test('Pages: nothing is lost or cut, and repeated table headers count towards the height', () => {
  const rows = Array.from({ length: 50 }, () => ({ height: 10, head: 5 }));
  const pages = paginate(rows, 100);
  assert.deepEqual(pages.flat(), rows.map((_, i) => i));
  assert.equal(pages[0].length, 10);
  assert.equal(pages[1].length, 9); // 5 of the 100 go to the header
  assert.deepEqual(paginate([{ height: 85 }, { height: 10, keepWithNext: true }, { height: 10 }], 100), [[0], [1, 2]]);
  assert.deepEqual(paginate([{ height: 500 }], 100), [[0]]);
  assert.deepEqual(paginate([], 100), [[]]);
});

test('Documents open inside the app: no popup windows, and typed text is escaped', () => {
  const service = fs.readFileSync(path.join(root, 'utils/printService.ts'), 'utf8');
  assert.doesNotMatch(service, /window\.open|document\.write/);
  assert.doesNotMatch(service, /\$\{(item\.name|order\.customerName|shift\.userName|notes)\}/);
  for (const page of ['POS', 'Sales', 'Purchases', 'Shifts', 'Reports', 'Customers']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, `pages/${page}.tsx`), 'utf8'), /window\.print|XLSX\.writeFile/);
  }
});
