const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { ensureColumns } = require('../columns');
const { notify } = require('../lib/notify');
const { HttpError } = require('../lib/authCore');
const { roundMoney } = require('../lib/money');
const { ensureD3Schema } = require('../lib/d3Schema');
const { writeAudit } = require('../lib/userAuth');

const DEFAULT_FLOOR_ID = 'floor-ground';
const VALID_SHAPES = new Set(['square', 'rect', 'round']);
const VALID_TABLE_AREAS = new Set(['indoor', 'outdoor']);
const VALID_FLOOR_AREAS = new Set(['indoor', 'outdoor', 'mixed']);
const VALID_ZONE_KINDS = new Set(['indoor', 'outdoor', 'vip', 'bar', 'kitchen', 'entrance', 'divider']);

let floorsSchemaReady = null;

async function ensureFloorsSchema() {
  if (!floorsSchemaReady) {
    floorsSchemaReady = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS floors (
          id VARCHAR(100) PRIMARY KEY,
          name_ar VARCHAR(120) NOT NULL,
          name_en VARCHAR(120) NOT NULL,
          sort_order INTEGER DEFAULT 0,
          area_type VARCHAR(20) DEFAULT 'mixed',
          width INTEGER DEFAULT 1000,
          height INTEGER DEFAULT 640,
          bg_color VARCHAR(40),
          zones JSONB DEFAULT '[]',
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      await ensureColumns('tables', {
        tab: 'JSONB',
        floor_id: "VARCHAR(100) DEFAULT 'floor-ground'",
        area_type: "VARCHAR(20) DEFAULT 'indoor'",
        shape: "VARCHAR(20) DEFAULT 'rect'",
        width: 'INTEGER DEFAULT 120',
        height: 'INTEGER DEFAULT 100',
        rotation: 'INTEGER DEFAULT 0',
        color: 'VARCHAR(30)',
      });
      await ensureD3Schema();

      // Seed default ground floor if none exists
      const { rows } = await query('SELECT COUNT(*) FROM floors');
      if (parseInt(rows[0]?.count || '0', 10) === 0) {
        const defaultZones = [
          {
            id: 'zone-indoor-main',
            labelAr: 'الصالة الداخلية (Indoor)',
            labelEn: 'Indoor Hall',
            kind: 'indoor',
            x: 24,
            y: 24,
            width: 580,
            height: 590,
          },
          {
            id: 'zone-outdoor-terrace',
            labelAr: 'التراس الخارجي (Outdoor)',
            labelEn: 'Outdoor Terrace',
            kind: 'outdoor',
            x: 628,
            y: 24,
            width: 348,
            height: 590,
          },
        ];
        await query(
          `INSERT INTO floors (id, name_ar, name_en, sort_order, area_type, width, height, bg_color, zones)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
          [DEFAULT_FLOOR_ID, 'الدور الأرضي', 'Ground Floor', 0, 'mixed', 1000, 640, null, JSON.stringify(defaultZones)]
        );
      }
      await query(
        "UPDATE tables SET floor_id=$1 WHERE floor_id IS NULL OR floor_id=''",
        [DEFAULT_FLOOR_ID]
      );
    })().catch(err => {
      floorsSchemaReady = null;
      throw err;
    });
  }
  return floorsSchemaReady;
}

router.use((_req, _res, next) => {
  ensureFloorsSchema().then(() => next(), next);
});

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

const clampInt = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

const toClient = r => ({
  id: r.id,
  name: r.name,
  capacity: r.capacity,
  status: r.status,
  x: r.x == null ? null : Number(r.x),
  y: r.y == null ? null : Number(r.y),
  floorId: r.floor_id || DEFAULT_FLOOR_ID,
  areaType: VALID_TABLE_AREAS.has(r.area_type) ? r.area_type : 'indoor',
  shape: VALID_SHAPES.has(r.shape) ? r.shape : 'rect',
  width: r.width == null ? 120 : Number(r.width),
  height: r.height == null ? 100 : Number(r.height),
  rotation: r.rotation == null ? 0 : Number(r.rotation),
  color: r.color || null,
  tab: parseJson(r.tab, null),
});

const toFloorClient = r => ({
  id: r.id,
  nameAr: r.name_ar,
  nameEn: r.name_en,
  sortOrder: Number(r.sort_order ?? 0),
  areaType: VALID_FLOOR_AREAS.has(r.area_type) ? r.area_type : 'mixed',
  width: Number(r.width ?? 1000),
  height: Number(r.height ?? 640),
  bgColor: r.bg_color || null,
  zones: Array.isArray(parseJson(r.zones, [])) ? parseJson(r.zones, []) : [],
});

function sanitizeZones(rawZones) {
  if (!Array.isArray(rawZones)) return [];
  return rawZones
    .filter(z => z && typeof z === 'object')
    .slice(0, 60)
    .map((z, idx) => ({
      id: (typeof z.id === 'string' && z.id.trim()) ? z.id.trim().slice(0, 80) : `zone-${Date.now()}-${idx}`,
      labelAr: String(z.labelAr || z.labelEn || 'منطقة').slice(0, 80),
      labelEn: String(z.labelEn || z.labelAr || 'Zone').slice(0, 80),
      kind: VALID_ZONE_KINDS.has(z.kind) ? z.kind : 'indoor',
      x: clampInt(z.x, 0, 4000, 20),
      y: clampInt(z.y, 0, 4000, 20),
      width: clampInt(z.width, 20, 4000, 240),
      height: clampInt(z.height, 12, 4000, 180),
      ...(typeof z.color === 'string' && z.color.trim() ? { color: z.color.trim().slice(0, 30) } : {}),
    }));
}

function collectExistingTabLines(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const tab = parseJson(row?.tab, null);
    if (!tab || !Array.isArray(tab.batches)) continue;
    for (const b of tab.batches) {
      for (const l of b?.lines || []) {
        if (l && typeof l.lineId === 'string' && l.lineId.trim()) {
          map.set(l.lineId.trim(), l);
        }
      }
    }
  }
  return map;
}

/**
 * B1-R3-1 & B1-R3-2: Server is the sole authority for table tab line prices and stable lineIds.
 * - Existing lines (matching lineId + item/variant/addons identity on server) keep their stored price (B1-R2-5).
 * - New lines are always priced from `menu_items`, ignoring any client-supplied price.
 */
async function sanitizeAndPriceTab(tx, incomingTab, existingLineMap) {
  if (incomingTab === null || incomingTab === undefined) return null;
  if (typeof incomingTab !== 'object' || !Array.isArray(incomingTab.batches)) {
    throw new HttpError(422, 'VALIDATION', 'بيانات حساب الطاولة غير صالحة');
  }

  const { rows: menuRows } = await tx.query('SELECT * FROM menu_items');
  const menuMap = new Map(menuRows.map(m => [m.id, m]));
  const usedLineIds = new Set();
  const sanitizedBatches = [];

  for (let bi = 0; bi < incomingTab.batches.length; bi++) {
    const b = incomingTab.batches[bi];
    if (!b || typeof b !== 'object') continue;
    const batchId = (typeof b.id === 'string' && b.id.trim()) ? b.id.trim() : `b-${Date.now()}-${bi}`;
    const rawLines = Array.isArray(b.lines) ? b.lines : [];
    const sanitizedLines = [];

    for (let li = 0; li < rawLines.length; li++) {
      const l = rawLines[li];
      if (!l || typeof l !== 'object') continue;
      const menuItemId = String(l.menuItemId || l.id || '').trim();
      if (!menuItemId) {
        throw new HttpError(422, 'VALIDATION', 'معرّف الصنف مطلوب في حساب الطاولة');
      }
      const qty = Number(l.quantity ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new HttpError(422, 'VALIDATION', 'كمية الصنف غير صالحة');
      }

      let lineId = (typeof l.lineId === 'string' && l.lineId.trim()) ? l.lineId.trim() : `${batchId}:${li}`;
      if (usedLineIds.has(lineId)) {
        lineId = `${lineId}:${crypto.randomUUID().slice(0, 8)}`;
      }
      usedLineIds.add(lineId);

      const incomingVariantId = l.selectedVariant?.id ? String(l.selectedVariant.id) : '';
      const incomingAddonIds = Array.isArray(l.selectedAddons)
        ? l.selectedAddons.map(a => String(a?.id || a || '')).filter(Boolean).sort()
        : [];

      const prev = existingLineMap?.get(lineId);
      let remainingNewQty = qty;
      if (prev) {
        const prevMenuId = String(prev.menuItemId || prev.id || '');
        const prevVariantId = prev.selectedVariant?.id ? String(prev.selectedVariant.id) : '';
        const prevAddonIds = Array.isArray(prev.selectedAddons)
          ? prev.selectedAddons.map(a => String(a?.id || a || '')).filter(Boolean).sort()
          : [];
        const prevQty = Number(prev.quantity || 0);
        if (
          prevMenuId === menuItemId &&
          prevVariantId === incomingVariantId &&
          prevAddonIds.join(',') === incomingAddonIds.join(',')
        ) {
          // B1-R4-1: Keep original quantity (up to prevQty) at stored price; any increase is priced at current menu price as a new line
          const keptQty = Math.min(qty, prevQty);
          if (keptQty > 0) {
            sanitizedLines.push({
              ...prev,
              id: prevMenuId,
              menuItemId: prevMenuId,
              lineId,
              quantity: keptQty,
              notes: typeof l.notes === 'string' ? l.notes.slice(0, 300) : (prev.notes || ''),
              image: '',
            });
          }
          remainingNewQty = qty - keptQty;
          if (remainingNewQty <= 0) {
            continue;
          }
          lineId = `${lineId}:add:${crypto.randomUUID().slice(0, 8)}`;
          usedLineIds.add(lineId);
        }
      }

      const menuRow = menuMap.get(menuItemId);
      if (!menuRow) {
        throw new HttpError(422, 'VALIDATION', `الصنف غير موجود: ${menuItemId}`);
      }
      const variants = parseJson(menuRow.variants, []);
      const addons = parseJson(menuRow.addons, []);
      let unitPrice = parseFloat(menuRow.base_price || 0);
      let selectedVariant;
      if (incomingVariantId) {
        const foundVar = variants.find(v => String(v.id) === incomingVariantId);
        if (!foundVar) {
          throw new HttpError(422, 'VALIDATION', 'الحجم غير صالح');
        }
        unitPrice = parseFloat(foundVar.price ?? unitPrice);
        selectedVariant = foundVar;
      }
      const selectedAddons = [];
      for (const aId of incomingAddonIds) {
        const foundAddon = addons.find(a => String(a.id) === aId);
        if (!foundAddon) {
          throw new HttpError(422, 'VALIDATION', 'الإضافة غير صالحة');
        }
        unitPrice = roundMoney(unitPrice + parseFloat(foundAddon.price || 0));
        selectedAddons.push(foundAddon);
      }
      unitPrice = roundMoney(unitPrice);

      sanitizedLines.push({
        id: menuItemId,
        menuItemId,
        lineId,
        nameAr: menuRow.name_ar,
        nameEn: menuRow.name_en,
        basePrice: roundMoney(parseFloat(menuRow.base_price || 0)),
        categoryId: menuRow.category_id || '',
        available: Boolean(menuRow.available),
        image: '',
        quantity: remainingNewQty,
        ...(selectedVariant ? { selectedVariant } : {}),
        selectedAddons,
        notes: typeof l.notes === 'string' ? l.notes.slice(0, 300) : '',
        totalItemPrice: unitPrice,
      });
    }

    if (sanitizedLines.length > 0) {
      sanitizedBatches.push({
        id: batchId,
        sentAt: b.sentAt || new Date().toISOString(),
        status: b.status || 'pending',
        lines: sanitizedLines,
      });
    }
  }

  if (sanitizedBatches.length === 0) return null;
  return {
    openedAt: incomingTab.openedAt || new Date().toISOString(),
    batches: sanitizedBatches,
  };
}

function hasOpenTabRow(row) {
  const tab = parseJson(row?.tab, null);
  return Boolean(tab && Array.isArray(tab.batches) && tab.batches.some(b => Array.isArray(b?.lines) && b.lines.length > 0));
}

// ── Floors routes (registered before /:id) ──────────────────────────────────

router.get('/floors', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM floors ORDER BY sort_order ASC, name_ar ASC');
    res.json(rows.map(toFloorClient));
  } catch (e) { next(e); }
});

router.post('/floors', async (req, res, next) => {
  try {
    const body = req.body || {};
    const nameAr = String(body.nameAr || body.nameEn || '').trim();
    const nameEn = String(body.nameEn || body.nameAr || '').trim();
    if (!nameAr) {
      throw new HttpError(422, 'VALIDATION', 'اسم الدور مطلوب', { nameAr: 'required' });
    }
    const id = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim().slice(0, 100) : `floor-${Date.now()}`;
    const sortOrder = clampInt(body.sortOrder, 0, 999, 0);
    const areaType = VALID_FLOOR_AREAS.has(body.areaType) ? body.areaType : 'mixed';
    const width = clampInt(body.width, 400, 3000, 1000);
    const height = clampInt(body.height, 300, 2400, 640);
    const bgColor = typeof body.bgColor === 'string' && body.bgColor.trim() ? body.bgColor.trim().slice(0, 40) : null;
    const zones = sanitizeZones(body.zones);

    await query(
      `INSERT INTO floors (id, name_ar, name_en, sort_order, area_type, width, height, bg_color, zones, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
       ON CONFLICT (id) DO UPDATE SET name_ar=$2, name_en=$3, sort_order=$4, area_type=$5, width=$6, height=$7, bg_color=$8, zones=$9, updated_at=NOW()`,
      [id, nameAr, nameEn, sortOrder, areaType, width, height, bgColor, JSON.stringify(zones)]
    );
    const { rows } = await query('SELECT * FROM floors WHERE id=$1', [id]);
    res.json(rows[0] ? toFloorClient(rows[0]) : { id, nameAr, nameEn, sortOrder, areaType, width, height, bgColor, zones });
  } catch (e) { next(e); }
});

router.put('/floors/:id', async (req, res, next) => {
  try {
    const body = req.body || {};
    const { rows: existing } = await query('SELECT * FROM floors WHERE id=$1', [req.params.id]);
    if (!existing[0]) {
      throw new HttpError(404, 'NOT_FOUND', 'الدور غير موجود');
    }
    const prev = toFloorClient(existing[0]);
    const nameAr = String(body.nameAr ?? prev.nameAr).trim();
    const nameEn = String(body.nameEn ?? prev.nameEn).trim();
    if (!nameAr) {
      throw new HttpError(422, 'VALIDATION', 'اسم الدور مطلوب', { nameAr: 'required' });
    }
    const sortOrder = clampInt(body.sortOrder, 0, 999, prev.sortOrder);
    const areaType = VALID_FLOOR_AREAS.has(body.areaType) ? body.areaType : prev.areaType;
    const width = clampInt(body.width, 400, 3000, prev.width);
    const height = clampInt(body.height, 300, 2400, prev.height);
    const bgColor = 'bgColor' in body
      ? (typeof body.bgColor === 'string' && body.bgColor.trim() ? body.bgColor.trim().slice(0, 40) : null)
      : prev.bgColor;
    const zones = 'zones' in body ? sanitizeZones(body.zones) : prev.zones;

    await query(
      `UPDATE floors SET name_ar=$2, name_en=$3, sort_order=$4, area_type=$5, width=$6, height=$7, bg_color=$8, zones=$9, updated_at=NOW() WHERE id=$1`,
      [req.params.id, nameAr, nameEn, sortOrder, areaType, width, height, bgColor, JSON.stringify(zones)]
    );
    const { rows } = await query('SELECT * FROM floors WHERE id=$1', [req.params.id]);
    res.json(toFloorClient(rows[0]));
  } catch (e) { next(e); }
});

router.delete('/floors/:id', async (req, res, next) => {
  try {
    const floorId = req.params.id;
    const result = await withTransaction(async tx => {
      const { rows: allFloors } = await tx.query('SELECT id FROM floors ORDER BY sort_order ASC, id ASC');
      if (allFloors.length <= 1) {
        throw new HttpError(409, 'LAST_FLOOR', 'لا يمكن حذف الدور الوحيد في المكان');
      }
      const fallback = allFloors.find(f => f.id !== floorId);
      if (!fallback) {
        throw new HttpError(404, 'NOT_FOUND', 'الدور غير موجود');
      }
      const { rows: floorTables } = await tx.query('SELECT id, tab FROM tables WHERE floor_id=$1', [floorId]);
      if (floorTables.some(hasOpenTabRow)) {
        throw new HttpError(409, 'FLOOR_HAS_OPEN_TABS', 'لا يمكن حذف دور يحتوي على طاولات عليها حساب مفتوح');
      }
      if (floorTables.length > 0) {
        await tx.query('UPDATE tables SET floor_id=$2, updated_at=NOW() WHERE floor_id=$1', [floorId, fallback.id]);
      }
      await tx.query('DELETE FROM floors WHERE id=$1', [floorId]);
      return { ok: true, movedTablesTo: fallback.id };
    });
    res.json(result);
  } catch (e) { next(e); }
});

// ── Batch layout save (never touches tab) ───────────────────────────────────

router.put('/layout/batch', async (req, res, next) => {
  try {
    const items = Array.isArray(req.body?.tables) ? req.body.tables : null;
    if (!items) {
      throw new HttpError(422, 'VALIDATION', 'قائمة الطاولات مطلوبة');
    }
    const updated = await withTransaction(async tx => {
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || !item.id.trim()) {
          throw new HttpError(422, 'VALIDATION', 'معرّف الطاولة مطلوب');
        }
        const { rows: existing } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [item.id]);
        if (!existing[0]) continue;
        const prev = toClient(existing[0]);
        const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 100) : prev.name;
        const capacity = clampInt(item.capacity, 1, 50, prev.capacity || 4);
        const x = item.x === null ? null : clampInt(item.x, 0, 4000, prev.x ?? 40);
        const y = item.y === null ? null : clampInt(item.y, 0, 4000, prev.y ?? 40);
        const floorId = (typeof item.floorId === 'string' && item.floorId.trim()) ? item.floorId.trim().slice(0, 100) : prev.floorId;
        const areaType = VALID_TABLE_AREAS.has(item.areaType) ? item.areaType : prev.areaType;
        const shape = VALID_SHAPES.has(item.shape) ? item.shape : prev.shape;
        const width = clampInt(item.width, 60, 500, prev.width || 120);
        const height = clampInt(item.height, 60, 500, prev.height || 100);
        const rotation = clampInt(item.rotation, 0, 359, prev.rotation || 0);
        const color = 'color' in item
          ? (typeof item.color === 'string' && item.color.trim() ? item.color.trim().slice(0, 30) : null)
          : prev.color;

        await tx.query(
          `UPDATE tables
           SET name=$2, capacity=$3, x=$4, y=$5, floor_id=$6, area_type=$7, shape=$8, width=$9, height=$10, rotation=$11, color=$12, updated_at=NOW()
           WHERE id=$1`,
          [item.id, name, capacity, x, y, floorId, areaType, shape, width, height, rotation, color]
        );
      }
      const { rows } = await tx.query('SELECT * FROM tables ORDER BY name');
      return rows.map(toClient);
    });
    res.json({ ok: true, tables: updated });
  } catch (e) { next(e); }
});

// ── Tables CRUD ─────────────────────────────────────────────────────────────

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM tables ORDER BY name');
    res.json(rows.map(toClient));
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const { id, name, capacity, status, x, y, floorId, areaType, shape, width, height, rotation, color, tab } = req.body;
    const saved = await withTransaction(async tx => {
      const pricedTab = tab ? await sanitizeAndPriceTab(tx, tab, new Map()) : null;
      const safeFloor = (typeof floorId === 'string' && floorId.trim()) ? floorId.trim().slice(0, 100) : DEFAULT_FLOOR_ID;
      const safeArea = VALID_TABLE_AREAS.has(areaType) ? areaType : 'indoor';
      const safeShape = VALID_SHAPES.has(shape) ? shape : 'rect';
      const safeW = clampInt(width, 60, 500, safeShape === 'round' || safeShape === 'square' ? 110 : 130);
      const safeH = clampInt(height, 60, 500, safeShape === 'round' || safeShape === 'square' ? 110 : 96);
      const safeRot = clampInt(rotation, 0, 359, 0);
      const safeColor = typeof color === 'string' && color.trim() ? color.trim().slice(0, 30) : null;
      await tx.query(
        `INSERT INTO tables (id, name, capacity, status, x, y, floor_id, area_type, shape, width, height, rotation, color, tab)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (id) DO UPDATE SET name=$2, capacity=$3, status=$4, x=$5, y=$6, floor_id=$7, area_type=$8, shape=$9, width=$10, height=$11, rotation=$12, color=$13, updated_at=NOW()`,
        [id, name, capacity || 4, status || 'available', x ?? null, y ?? null, safeFloor, safeArea, safeShape, safeW, safeH, safeRot, safeColor, pricedTab ? JSON.stringify(pricedTab) : null]
      );
      const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1', [id]);
      return rows[0] ? toClient(rows[0]) : { ...req.body, tab: pricedTab };
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const body = req.body || {};
    const saved = await withTransaction(async tx => {
      const { rows: existingRows } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [req.params.id]);
      const prev = existingRows[0] ? toClient(existingRows[0]) : null;
      const name = body.name ?? prev?.name ?? '';
      const capacity = clampInt(body.capacity, 1, 50, prev?.capacity || 4);
      const status = body.status ?? prev?.status ?? 'available';
      const x = 'x' in body ? (body.x ?? null) : (prev?.x ?? null);
      const y = 'y' in body ? (body.y ?? null) : (prev?.y ?? null);
      const floorId = ('floorId' in body && typeof body.floorId === 'string' && body.floorId.trim())
        ? body.floorId.trim().slice(0, 100)
        : (prev?.floorId || DEFAULT_FLOOR_ID);
      const areaType = VALID_TABLE_AREAS.has(body.areaType) ? body.areaType : (prev?.areaType || 'indoor');
      const shape = VALID_SHAPES.has(body.shape) ? body.shape : (prev?.shape || 'rect');
      const width = 'width' in body ? clampInt(body.width, 60, 500, prev?.width || 120) : (prev?.width || 120);
      const height = 'height' in body ? clampInt(body.height, 60, 500, prev?.height || 100) : (prev?.height || 100);
      const rotation = 'rotation' in body ? clampInt(body.rotation, 0, 359, prev?.rotation || 0) : (prev?.rotation || 0);
      const color = 'color' in body
        ? (typeof body.color === 'string' && body.color.trim() ? body.color.trim().slice(0, 30) : null)
        : (prev?.color ?? null);

      await tx.query(
        `UPDATE tables
         SET name=$2, capacity=$3, status=$4, x=$5, y=$6, floor_id=$7, area_type=$8, shape=$9, width=$10, height=$11, rotation=$12, color=$13, updated_at=NOW()
         WHERE id=$1`,
        [req.params.id, name, capacity, status, x, y, floorId, areaType, shape, width, height, rotation, color]
      );
      // Only a client that knows about open bills sends this key, so an older one can never wipe a bill.
      if ('tab' in body) {
        // B1-R4-1: Only lines already stored on THIS table may keep their stored price;
        // copying a lineId from another table cannot inherit its old price.
        const existingLineMap = collectExistingTabLines(existingRows);
        const pricedTab = await sanitizeAndPriceTab(tx, body.tab, existingLineMap);
        await tx.query(
          'UPDATE tables SET tab=$2, updated_at=NOW() WHERE id=$1',
          [req.params.id, pricedTab ? JSON.stringify(pricedTab) : null]
        );
      }
      const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1', [req.params.id]);
      return rows[0] ? toClient(rows[0]) : { ...body, id: req.params.id };
    });
    res.json(saved);
  } catch (e) { next(e); }
});

router.post('/transfer', async (req, res, next) => {
  try {
    const { fromId, toId, mode = 'transfer' } = req.body || {};
    if (!fromId || !toId || fromId === toId) {
      throw new HttpError(422, 'VALIDATION', 'يجب اختيار طاولتين مختلفتين');
    }
    if (mode !== 'transfer' && mode !== 'merge') {
      throw new HttpError(422, 'VALIDATION', 'نوع العملية غير صالح');
    }
    const result = await withTransaction(async tx => {
      const sortedIds = [String(fromId), String(toId)].sort();
      const locked = new Map();
      for (const tid of sortedIds) {
        const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [tid]);
        if (!rows[0]) throw new HttpError(422, 'VALIDATION', 'الطاولة غير موجودة');
        locked.set(tid, toClient(rows[0]));
      }
      const from = locked.get(String(fromId));
      const to = locked.get(String(toId));
      const fromHasTab = Boolean(from.tab?.batches?.some(b => (b.lines || []).length > 0));
      const toHasTab = Boolean(to.tab?.batches?.some(b => (b.lines || []).length > 0));
      if (!fromHasTab) throw new HttpError(409, 'NO_TAB', 'لا يوجد حساب مفتوح على الطاولة المصدر');
      if (mode === 'transfer' && (to.status === 'occupied' || toHasTab)) {
        throw new HttpError(409, 'TARGET_BUSY', 'الطاولة المختارة مشغولة');
      }
      const nextToTab = mode === 'merge' && toHasTab
        ? {
            openedAt: (to.tab.openedAt <= from.tab.openedAt) ? to.tab.openedAt : from.tab.openedAt,
            batches: [...(to.tab.batches || []), ...(from.tab.batches || [])],
          }
        : from.tab;
      await tx.query("UPDATE tables SET status='available', tab=NULL, updated_at=NOW() WHERE id=$1", [from.id]);
      await tx.query("UPDATE tables SET status='occupied', tab=$2, updated_at=NOW() WHERE id=$1", [to.id, JSON.stringify(nextToTab)]);
      const { rows: fRows } = await tx.query('SELECT * FROM tables WHERE id=$1', [from.id]);
      const { rows: tRows } = await tx.query('SELECT * FROM tables WHERE id=$1', [to.id]);
      return { from: toClient(fRows[0]), to: toClient(tRows[0]) };
    });
    res.json(result);
  } catch (e) { next(e); }
});

router.post('/:id/void-line', async (req, res, next) => {
  try {
    const { lineId, reason } = req.body || {};
    if (!lineId || typeof lineId !== 'string' || !lineId.trim()) {
      throw new HttpError(422, 'VALIDATION', 'معرّف السطر مطلوب', { lineId: 'مطلوب' });
    }
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      throw new HttpError(422, 'VALIDATION', 'سبب الإلغاء إجباري', { reason: 'مطلوب' });
    }
    const cleanReason = reason.trim().slice(0, 300);
    const events = [];
    const updated = await withTransaction(async tx => {
      const { rows } = await tx.query('SELECT * FROM tables WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'الطاولة غير موجودة');
      const tab = parseJson(rows[0].tab, null);
      if (!tab || !Array.isArray(tab.batches)) {
        throw new HttpError(409, 'NO_TAB', 'لا يوجد حساب مفتوح على الطاولة');
      }
      let foundLine = null;
      const now = new Date().toISOString();
      for (const b of tab.batches) {
        for (const l of b.lines || []) {
          if (l.lineId === lineId.trim() && !l.voided) {
            l.voided = true;
            l.voidReason = cleanReason;
            l.voidedAt = now;
            l.voidedBy = req.user.name || req.user.username || req.user.id;
            foundLine = l;
            break;
          }
        }
        if (foundLine) break;
      }
      if (!foundLine) {
        throw new HttpError(404, 'LINE_NOT_FOUND', 'السطر غير موجود أو ملغي بالفعل');
      }
      const hasActive = tab.batches.some(b => (b.lines || []).some(l => !l.voided && l.quantity > 0));
      const nextStatus = hasActive ? 'occupied' : 'available';
      await tx.query(
        'UPDATE tables SET status=$2, tab=$3, updated_at=NOW() WHERE id=$1',
        [req.params.id, nextStatus, JSON.stringify(tab)]
      );
      const itemAr = foundLine.nameAr || foundLine.nameEn || '';
      const by = req.user.name || req.user.username;
      events.push({
        kind: 'table_void', ref: lineId.trim(), type: 'warning',
        titleAr: `إلغاء صنف من ${rows[0].name}`, titleEn: `Item voided: ${rows[0].name}`,
        messageAr: `${foundLine.quantity} × ${itemAr} بواسطة ${by}. السبب: ${cleanReason}`,
        messageEn: `${foundLine.quantity} × ${foundLine.nameEn || itemAr} by ${by}. Reason: ${cleanReason}`,
      });
      await writeAudit(tx, req.user, 'table.void_line', 'table', req.params.id, {
        lineId: lineId.trim(),
        menuItemId: foundLine.menuItemId || foundLine.id,
        quantity: foundLine.quantity,
        unitPrice: foundLine.totalItemPrice,
        reason: cleanReason,
      });
      const { rows: afterRows } = await tx.query('SELECT * FROM tables WHERE id=$1', [req.params.id]);
      return toClient(afterRows[0]);
    });
    await notify(req, events);
    res.json(updated);
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { rows } = await query('SELECT id, tab FROM tables WHERE id=$1', [req.params.id]);
    if (rows[0] && hasOpenTabRow(rows[0])) {
      throw new HttpError(409, 'TABLE_HAS_OPEN_TAB', 'لا يمكن حذف طاولة عليها حساب مفتوح');
    }
    await query('DELETE FROM tables WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.ensureFloorsSchema = ensureFloorsSchema;
router._resetFloorsSchemaForTest = () => { floorsSchemaReady = null; };

module.exports = router;
