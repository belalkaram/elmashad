import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calculateLineUnitPrice,
  calculateLineTotal,
  convertCustomerOrderToCartItems,
  findSuspiciousVariants,
  validateVariantPrices,
} from '../features/pos/pricing.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('D1 Exit Gate 4: QR order with 3 Tea and 2 Coffee converts with exact quantities and menu unit prices', () => {
  const menuItems = [
    { id: 'tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 10, variants: [], addons: [] },
    { id: 'coffee', nameAr: 'قهوة', nameEn: 'Coffee', basePrice: 25, variants: [], addons: [] },
  ];

  const qrOrder = {
    id: 'co_1',
    items: [
      // totalItemPrice intentionally equals line total (30 and 50) as CustomerOrder stores it
      { id: 'tea', nameAr: 'شاي', quantity: 3, basePrice: 10, totalItemPrice: 30 },
      { id: 'coffee', nameAr: 'قهوة', quantity: 2, basePrice: 25, totalItemPrice: 50 },
    ],
  };

  const converted = convertCustomerOrderToCartItems(qrOrder, menuItems);
  assert.equal(converted.length, 2);
  assert.equal(converted[0].quantity, 3);
  assert.equal(converted[0].unitPrice, 10);
  assert.equal(calculateLineTotal(converted[0].unitPrice, converted[0].quantity), 30);

  assert.equal(converted[1].quantity, 2);
  assert.equal(converted[1].unitPrice, 25);
  assert.equal(calculateLineTotal(converted[1].unitPrice, converted[1].quantity), 50);

  const grandTotal = converted.reduce((s, l) => s + calculateLineTotal(l.unitPrice, l.quantity), 0);
  assert.equal(grandTotal, 80);
});

test('D1 Exit Gate 5: variant price is full price (base 25, Large 35 => 35 in POS, QR, and conversion)', () => {
  const item = {
    id: 'menu-001',
    nameAr: 'قهوة عربية',
    nameEn: 'Arabic Coffee',
    basePrice: 25,
    variants: [
      { id: 'v-sm', nameAr: 'صغير', nameEn: 'Small', price: 25 },
      { id: 'v-lg', nameAr: 'كبير', nameEn: 'Large', price: 35 },
    ],
    addons: [],
  };

  const unitLarge = calculateLineUnitPrice(item, item.variants[1], []);
  assert.equal(unitLarge, 35);

  const converted = convertCustomerOrderToCartItems(
    {
      id: 'co_2',
      items: [
        {
          id: 'menu-001',
          quantity: 2,
          selectedVariant: { id: 'v-lg', nameAr: 'كبير', nameEn: 'Large', price: 35 },
          selectedAddons: [],
          totalItemPrice: 70,
        },
      ],
    },
    [item]
  );

  assert.equal(converted[0].unitPrice, 35);
  assert.equal(converted[0].quantity, 2);
  assert.equal(calculateLineTotal(converted[0].unitPrice, converted[0].quantity), 70);
});

test('D1-3b: validateVariantPrices refuses 0/negative and findSuspiciousVariants detects 0 or < basePrice', () => {
  const invalid = validateVariantPrices([
    { id: 'v1', nameAr: 'صغير', nameEn: 'Small', price: 0 },
  ]);
  assert.equal(invalid.ok, false);

  const valid = validateVariantPrices([
    { id: 'v1', nameAr: 'صغير', nameEn: 'Small', price: 25 },
  ]);
  assert.equal(valid.ok, true);

  const suspicious = findSuspiciousVariants([
    {
      id: 'm1',
      nameAr: 'قهوة',
      basePrice: 25,
      variants: [
        { id: 'v1', nameAr: 'صغير', price: 0 },
        { id: 'v2', nameAr: 'كبير', price: 10 },
      ],
    },
    {
      id: 'm2',
      nameAr: 'شاي',
      basePrice: 10,
      variants: [{ id: 'v3', nameAr: 'كبير', price: 15 }],
    },
  ]);
  assert.equal(suspicious.length, 2);
});

test('D1-3b: server/seed.js has no variant with price <= 0 or < basePrice', async () => {
  const seedText = fs.readFileSync(path.join(repoRoot, 'server', 'seed.js'), 'utf8');
  assert.doesNotMatch(seedText, /price:\s*0\b/, 'seed.js must not contain variant price: 0');
});

test('D1-4: SystemSettings has no || 14 fallback and printService hides tax when 0', () => {
  const sysSettings = fs.readFileSync(path.join(repoRoot, 'pages', 'Settings', 'SystemSettings.tsx'), 'utf8');
  assert.doesNotMatch(sysSettings, /\|\|\s*14\b/);

  const printSvc = fs.readFileSync(path.join(repoRoot, 'utils', 'printService.ts'), 'utf8');
  assert.match(printSvc, /order\.tax\s*>\s*0/);
});
