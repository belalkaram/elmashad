const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { HttpError } = require('../lib/authCore');
const { toPiasters, fromPiasters, mulMoney, roundMoney } = require('../lib/money');
const { requireArray, requirePositiveNumber, optionalString } = require('../lib/validate');
const { loadCore, readConfig } = require('../platform/store');
const { MENU_SECTIONS, sectionOf, sortCategories } = require('../../core/menuSections.mjs');
const { notify, money, moneyEn } = require('../lib/notify');

const rateBuckets = new Map();
const ipBuckets = new Map();
const RATE_WINDOW_MS = 10 * 60_000;
const RATE_MAX = 10;
const IP_RATE_MAX = 120;

function checkRateLimit(req, tableNumber = '', sessionToken = '') {
  const now = Date.now();
  const ip = req.ip || req.headers['x-forwarded-for'] || 'unknown';
  const ipEntries = (ipBuckets.get(ip) || []).filter(ts => now - ts < RATE_WINDOW_MS);
  if (ipEntries.length >= IP_RATE_MAX) {
    throw new HttpError(429, 'RATE_LIMIT', 'طلبات كتير في وقت قصير، جرّب تاني بعد دقيقة.');
  }
  ipEntries.push(now);
  ipBuckets.set(ip, ipEntries);

  const key = `${tableNumber || 'none'}::${sessionToken || ip}`;
  const entries = (rateBuckets.get(key) || []).filter(ts => now - ts < RATE_WINDOW_MS);
  if (entries.length >= RATE_MAX) {
    throw new HttpError(429, 'RATE_LIMIT', 'طلبات كتير في وقت قصير، جرّب تاني بعد دقيقة.');
  }
  entries.push(now);
  rateBuckets.set(key, entries);

  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets.entries()) {
      if (!v.some(ts => now - ts < RATE_WINDOW_MS)) rateBuckets.delete(k);
    }
  }
}

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

const toPublicOrder = r => ({
  id: r.id,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  tableNumber: r.table_number,
  items: parseJson(r.items, []),
  subtotal: parseFloat(r.subtotal || 0),
  tax: parseFloat(r.tax || 0),
  total: parseFloat(r.total || 0),
  status: r.status,
  sessionToken: r.session_token,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

async function priceOrderItems(tx, rawItems) {
  const items = requireArray(rawItems, 'items', { min: 1 });
  const ids = [...new Set(items.map(it => String(it?.menuItemId || it?.id || '').trim()).filter(Boolean))];
  if (!ids.length) {
    throw new HttpError(422, 'VALIDATION', 'الأصناف غير صالحة', { items: 'مطلوب' });
  }

  const { rows: menuRows } = await tx.query('SELECT * FROM menu_items');
  const menuById = new Map(menuRows.map(r => [r.id, r]));

  // Q3: tax is disabled.
  const taxRate = 0;

  let subtotalPiasters = 0;
  const normalizedItems = [];

  for (let i = 0; i < items.length; i++) {
    const raw = items[i] || {};
    const menuItemId = String(raw.menuItemId || raw.id || '').trim();
    const menuRow = menuById.get(menuItemId);
    if (!menuRow) {
      throw new HttpError(422, 'VALIDATION', `الصنف غير موجود: ${menuItemId}`, { [`items[${i}].menuItemId`]: 'غير موجود' });
    }
    if (menuRow.available === false || menuRow.available === 0) {
      throw new HttpError(422, 'VALIDATION', `الصنف غير متاح حاليًا: ${menuRow.name_ar}`, { [`items[${i}].menuItemId`]: 'غير متاح' });
    }

    const quantity = requirePositiveNumber(raw.quantity ?? 1, `items[${i}].quantity`);
    const variants = parseJson(menuRow.variants, []);
    const addons = parseJson(menuRow.addons, []);

    let unitPrice = parseFloat(menuRow.base_price || 0);
    let selectedVariant = null;
    if (raw.selectedVariant) {
      const vId = raw.selectedVariant.id || raw.selectedVariant;
      const found = variants.find(v => v.id === vId || v.nameAr === raw.selectedVariant?.nameAr || v.nameEn === raw.selectedVariant?.nameEn);
      if (!found) {
        throw new HttpError(422, 'VALIDATION', 'الحجم المختار غير صالح', { [`items[${i}].selectedVariant`]: 'غير صالح' });
      }
      unitPrice = parseFloat(found.price ?? unitPrice);
      selectedVariant = { id: found.id, nameAr: found.nameAr, nameEn: found.nameEn, price: parseFloat(found.price) };
    }

    const selectedAddons = [];
    if (Array.isArray(raw.selectedAddons) && raw.selectedAddons.length > 0) {
      for (const a of raw.selectedAddons) {
        const aId = a?.id || a;
        const found = addons.find(ad => ad.id === aId || ad.nameAr === a?.nameAr || ad.nameEn === a?.nameEn);
        if (!found) {
          throw new HttpError(422, 'VALIDATION', 'الإضافة المختارة غير صالحة', { [`items[${i}].selectedAddons`]: 'غير صالحة' });
        }
        const addonPrice = parseFloat(found.price || 0);
        unitPrice = roundMoney(unitPrice + addonPrice);
        selectedAddons.push({ id: found.id, nameAr: found.nameAr, nameEn: found.nameEn, price: addonPrice });
      }
    }

    const linePiasters = toPiasters(mulMoney(unitPrice, quantity));
    subtotalPiasters += linePiasters;

    normalizedItems.push({
      id: raw.id || `${menuItemId}-${i}`,
      menuItemId,
      nameAr: menuRow.name_ar,
      nameEn: menuRow.name_en,
      quantity,
      unitPrice,
      selectedVariant,
      selectedAddons,
      notes: optionalString(raw.notes ?? raw.note ?? raw.specialRequest ?? '', 'notes', { max: 300 }) || '',
      totalItemPrice: unitPrice,
      lineTotal: fromPiasters(linePiasters),
    });
  }

  const subtotal = fromPiasters(subtotalPiasters);
  const tax = roundMoney(subtotal * taxRate);
  const total = roundMoney(subtotal + tax);

  return { normalizedItems, subtotal, tax, total };
}

// Everything the QR menu shows, in one small response.
router.get('/qr-menu', async (_req, res, next) => {
  try {
    const { effectiveFeatures, storeState } = await loadCore();
    const [{ config }, cats, items, settingsRes] = await Promise.all([
      readConfig(),
      query('SELECT id, name_ar, name_en FROM categories'),
      query('SELECT id, name_ar, name_en, base_price, category_id, available, variants FROM menu_items ORDER BY name_ar'),
      query('SELECT data FROM app_settings WHERE id=1'),
    ]);
    const features = effectiveFeatures(config);
    const settings = parseJson(settingsRes.rows[0]?.data, {});
    const open = storeState(config).open && features.has('page:qr');
    const sectionByCategory = new Map(cats.rows.map(c => [c.id, sectionOf({ id: c.id, nameAr: c.name_ar, nameEn: c.name_en }).key]));

    // The CDN answers at once with its last copy and renews it behind the scenes; the page asks again seconds later.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2, stale-while-revalidate=86400');
    res.json({
      open,
      ordering: open && features.has('cap:qr.ordering'),
      nameAr: settings.restaurantNameAr || 'Terrèa',
      nameEn: settings.restaurantNameEn || 'Terrèa',
      currency: settings.currencyAr || 'ج.م',
      sections: MENU_SECTIONS.map(s => ({
        key: s.key,
        nameAr: s.nameAr,
        nameEn: s.nameEn,
        items: !open ? [] : items.rows
          .filter(r => (sectionByCategory.get(r.category_id) ?? 'desserts') === s.key)
          .map(r => ({
            id: r.id,
            nameAr: r.name_ar,
            nameEn: r.name_en,
            price: parseFloat(r.base_price || 0),
            available: Boolean(r.available),
            sizes: parseJson(r.variants, []).map(v => ({ nameAr: v.nameAr, nameEn: v.nameEn, price: Number(v.price) })),
          })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/menu', async (_req, res, next) => {
  try {
    const [cats, items, tablesRes, settingsRes] = await Promise.all([
      query('SELECT id, name_ar, name_en, icon FROM categories ORDER BY name_ar'),
      query('SELECT id, name_ar, name_en, base_price, category_id, image, available, variants, addons FROM menu_items ORDER BY name_ar'),
      query('SELECT id, name, capacity, status FROM tables ORDER BY name'),
      query('SELECT data FROM app_settings WHERE id=1'),
    ]);

    const rawSettings = parseJson(settingsRes.rows[0]?.data, {});
    res.json({
      categories: sortCategories(cats.rows.map(r => ({
        id: r.id,
        nameAr: r.name_ar,
        nameEn: r.name_en,
        icon: r.icon,
      }))),
      menuItems: items.rows.map(r => ({
        id: r.id,
        nameAr: r.name_ar,
        nameEn: r.name_en,
        basePrice: parseFloat(r.base_price || 0),
        categoryId: r.category_id,
        image: r.image || '',
        available: Boolean(r.available),
        variants: parseJson(r.variants, []),
        addons: parseJson(r.addons, []),
      })),
      tables: tablesRes.rows.map(r => ({
        id: r.id,
        name: r.name,
        capacity: r.capacity,
        status: r.status,
      })),
      settings: {
        restaurantNameAr: rawSettings.restaurantNameAr || 'Terrèa',
        restaurantNameEn: rawSettings.restaurantNameEn || 'Terrèa',
        branchNameAr: rawSettings.branchNameAr || '',
        currencyAr: rawSettings.currencyAr || 'ج.م',
        currencyEn: rawSettings.currencyEn || 'EGP',
        taxRate: Number(rawSettings.taxRate || 0),
        serviceRate: Number(rawSettings.serviceRate || 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/orders/:token', async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT * FROM customer_orders WHERE session_token=$1 ORDER BY created_at DESC LIMIT 1',
      [req.params.token]
    );
    res.json(rows[0] ? toPublicOrder(rows[0]) : null);
  } catch (err) {
    next(err);
  }
});

router.post('/orders', async (req, res, next) => {
  try {
    const d = req.body || {};
    const tableNumber = optionalString(d.tableNumber, 'tableNumber', { max: 50 }) || '';
    const sessionToken = optionalString(d.sessionToken, 'sessionToken', { max: 200 }) || crypto.randomUUID();
    checkRateLimit(req, tableNumber, sessionToken);
    const customerName = optionalString(d.customerName, 'customerName', { max: 120 }) || 'عميل';
    const customerPhone = optionalString(d.customerPhone, 'customerPhone', { max: 40 }) || '';

    const created = await withTransaction(async tx => {
      if (tableNumber) {
        const tableRes = await tx.query('SELECT id FROM tables WHERE name=$1 OR id=$1', [tableNumber]);
        if (!tableRes.rows.length) {
          throw new HttpError(400, 'INVALID_TABLE', 'رقم الترابيزة غير موجود بالنظام.');
        }
        const openRes = await tx.query(
          "SELECT COUNT(*) AS count FROM customer_orders WHERE table_number=$1 AND status NOT IN ('completed','cancelled','rejected')",
          [tableNumber]
        );
        if (Number(openRes.rows[0]?.count || 0) >= 3) {
          throw new HttpError(429, 'TABLE_ORDER_LIMIT', 'يوجد 3 طلبات مفتوحة بالفعل لهذه الطاولة.');
        }
      }

      const { normalizedItems, subtotal, tax, total } = await priceOrderItems(tx, d.items);
      const orderId = `co_${crypto.randomUUID()}`;
      await tx.query(
        `INSERT INTO customer_orders (id, customer_name, customer_phone, table_number, items, subtotal, tax, total, status, session_token)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9)`,
        [orderId, customerName, customerPhone, tableNumber, JSON.stringify(normalizedItems), subtotal, tax, total, sessionToken]
      );
      const { rows } = await tx.query('SELECT * FROM customer_orders WHERE id=$1', [orderId]);
      return toPublicOrder(rows[0]);
    });

    await notify(req, [{
      kind: 'qr_order', ref: created.id, type: 'info',
      titleAr: tableNumber ? `طلب QR جديد: ${tableNumber}` : 'طلب QR جديد', titleEn: tableNumber ? `New QR order: ${tableNumber}` : 'New QR order',
      messageAr: `${customerName}، ${created.items.length} صنف بإجمالي ${money(created.total)}`,
      messageEn: `${customerName}, ${created.items.length} items, ${moneyEn(created.total)}`,
    }]);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.put('/orders/:id', async (req, res, next) => {
  try {
    checkRateLimit(req);
    const d = req.body || {};
    const sessionToken = optionalString(d.sessionToken, 'sessionToken', { max: 200 });
    if (!sessionToken) {
      throw new HttpError(401, 'TOKEN_REQUIRED', 'رمز الجلسة مطلوب لتعديل الطلب');
    }

    const updated = await withTransaction(async tx => {
      const { rows: existingRows } = await tx.query(
        'SELECT * FROM customer_orders WHERE id=$1 FOR UPDATE',
        [req.params.id]
      );
      const existing = existingRows[0];
      if (!existing) {
        throw new HttpError(404, 'NOT_FOUND', 'الطلب غير موجود');
      }
      if (existing.session_token !== sessionToken) {
        throw new HttpError(403, 'FORBIDDEN', 'لا يمكن تعديل طلب جلسة أخرى');
      }
      if (existing.status !== 'pending') {
        throw new HttpError(409, 'ORDER_LOCKED', 'لا يمكن تعديل الطلب بعد تأكيده');
      }

      const { normalizedItems, subtotal, tax, total } = await priceOrderItems(tx, d.items);
      await tx.query(
        `UPDATE customer_orders
         SET items=$2, subtotal=$3, tax=$4, total=$5, status='pending', updated_at=NOW()
         WHERE id=$1`,
        [req.params.id, JSON.stringify(normalizedItems), subtotal, tax, total]
      );
      const { rows } = await tx.query('SELECT * FROM customer_orders WHERE id=$1', [req.params.id]);
      return toPublicOrder(rows[0]);
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
