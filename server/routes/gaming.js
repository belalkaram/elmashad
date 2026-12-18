const crypto = require('crypto');
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { ensureD3Schema } = require('../lib/d3Schema');
const { HttpError } = require('../lib/authCore');
const { roundMoney } = require('../lib/money');

router.use((_req, _res, next) => { ensureD3Schema().then(() => next(), next); });

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

const toDevice = r => ({
  id: r.id, name: r.name, type: r.type,
  hourlyRate: parseFloat(r.hourly_rate || 0), status: r.status
});

const toSession = r => ({
  id: r.id, deviceId: r.device_id, deviceName: r.device_name, deviceType: r.device_type,
  hourlyRate: parseFloat(r.hourly_rate || 0),
  startTime: r.start_time, endTime: r.end_time,
  durationMinutes: r.duration_minutes,
  totalAmount: r.total_amount ? parseFloat(r.total_amount) : undefined,
  status: r.status, customerId: r.customer_id, customerName: r.customer_name,
  paymentMethod: r.payment_method === 'card' ? 'instapay' : r.payment_method, notes: r.notes,
  tab: parseJson(r.tab, []),
});

router.get('/devices', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM gaming_devices ORDER BY type, name');
    res.json(rows.map(toDevice));
  } catch (e) { next(e); }
});

router.post('/devices', async (req, res, next) => {
  try {
    const { id, name, type, hourlyRate, status } = req.body;
    await query(
      'INSERT INTO gaming_devices (id, name, type, hourly_rate, status) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO UPDATE SET name=$2, type=$3, hourly_rate=$4, status=$5, updated_at=NOW()',
      [id, name, type, hourlyRate||0, status||'available']
    );
    res.json(req.body);
  } catch (e) { next(e); }
});

router.put('/devices/:id', async (req, res, next) => {
  try {
    const { name, type, hourlyRate, status } = req.body;
    await query(
      'UPDATE gaming_devices SET name=$2, type=$3, hourly_rate=$4, status=$5, updated_at=NOW() WHERE id=$1',
      [req.params.id, name, type, hourlyRate||0, status||'available']
    );
    res.json({ ...req.body, id: req.params.id });
  } catch (e) { next(e); }
});

router.delete('/devices/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM gaming_devices WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.get('/sessions', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM gaming_sessions ORDER BY start_time DESC');
    res.json(rows.map(toSession));
  } catch (e) { next(e); }
});

router.post('/sessions', async (req, res, next) => {
  try {
    const d = req.body;
    await withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO gaming_sessions (id, device_id, device_name, device_type, hourly_rate, start_time, end_time, duration_minutes, total_amount, status, customer_id, customer_name, payment_method, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (id) DO UPDATE SET status=$10, end_time=$7, duration_minutes=$8, total_amount=$9, payment_method=$13, updated_at=NOW()`,
        [d.id, d.deviceId, d.deviceName, d.deviceType, d.hourlyRate||0,
         d.startTime, d.endTime||null, d.durationMinutes||null, d.totalAmount??null,
         d.status||'active', d.customerId||null, d.customerName||null, d.paymentMethod === 'card' ? 'instapay' : (d.paymentMethod||null), d.notes||null]
      );
      if ((d.status || 'active') === 'active' && d.deviceId) {
        await tx.query("UPDATE gaming_devices SET status='in_session', updated_at=NOW() WHERE id=$1", [d.deviceId]);
      }
    });
    res.json(req.body);
  } catch (e) { next(e); }
});

router.put('/sessions/:id', async (req, res, next) => {
  try {
    const d = req.body;
    await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE gaming_sessions SET status=$2, end_time=$3, duration_minutes=$4, total_amount=$5, payment_method=$6, updated_at=NOW() WHERE id=$1`,
        [req.params.id, d.status, d.endTime||null, d.durationMinutes||null, d.totalAmount??null, d.paymentMethod||null]
      );
      if (d.status === 'completed' || d.status === 'cancelled') {
        let deviceId = d.deviceId;
        if (!deviceId) {
          const { rows } = await tx.query('SELECT device_id FROM gaming_sessions WHERE id=$1', [req.params.id]);
          deviceId = rows[0]?.device_id;
        }
        if (deviceId) {
          await tx.query("UPDATE gaming_devices SET status='available', updated_at=NOW() WHERE id=$1", [deviceId]);
        }
      }
    });
    res.json({ ...d, id: req.params.id });
  } catch (e) { next(e); }
});

router.put('/sessions/:id/tab', async (req, res, next) => {
  try {
    const incomingLines = Array.isArray(req.body?.lines) ? req.body.lines : null;
    if (!incomingLines) {
      throw new HttpError(422, 'VALIDATION', 'قائمة الأصناف مطلوبة', { lines: 'مطلوبة' });
    }
    const updated = await withTransaction(async tx => {
      const { rows: gsRows } = await tx.query('SELECT * FROM gaming_sessions WHERE id=$1 FOR UPDATE', [req.params.id]);
      const gs = gsRows[0];
      if (!gs) throw new HttpError(404, 'NOT_FOUND', 'جلسة اللعب غير موجودة');
      if (gs.status !== 'active') throw new HttpError(409, 'SESSION_CLOSED', 'تم إنهاء هذه الجلسة بالفعل');

      const { rows: menuRows } = await tx.query('SELECT * FROM menu_items');
      const menuMap = new Map(menuRows.map(m => [m.id, m]));
      const pricedLines = [];
      for (let i = 0; i < incomingLines.length; i++) {
        const l = incomingLines[i] || {};
        const menuItemId = String(l.menuItemId || l.id || '').trim();
        if (!menuItemId) throw new HttpError(422, 'VALIDATION', 'معرّف الصنف مطلوب');
        const qty = Number(l.quantity ?? 0);
        if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(422, 'VALIDATION', 'كمية الصنف غير صالحة');
        const m = menuMap.get(menuItemId);
        if (!m) throw new HttpError(422, 'VALIDATION', `الصنف غير موجود: ${menuItemId}`);
        const variants = parseJson(m.variants, []);
        const addons = parseJson(m.addons, []);
        let unitPrice = parseFloat(m.base_price || 0);
        let selectedVariant;
        const vId = l.variantId || l.selectedVariant?.id;
        if (vId) {
          const fv = variants.find(v => String(v.id) === String(vId));
          if (!fv) throw new HttpError(422, 'VALIDATION', 'الحجم غير صالح');
          unitPrice = parseFloat(fv.price ?? unitPrice);
          selectedVariant = fv;
        }
        const aIds = Array.isArray(l.addonIds) ? l.addonIds : (Array.isArray(l.selectedAddons) ? l.selectedAddons.map(a => a?.id || a) : []);
        const selectedAddons = [];
        for (const aId of aIds) {
          const fa = addons.find(a => String(a.id) === String(aId));
          if (!fa) throw new HttpError(422, 'VALIDATION', 'الإضافة غير صالحة');
          unitPrice = roundMoney(unitPrice + parseFloat(fa.price || 0));
          selectedAddons.push(fa);
        }
        unitPrice = roundMoney(unitPrice);
        pricedLines.push({
          lineId: (typeof l.lineId === 'string' && l.lineId.trim()) ? l.lineId.trim() : `gs-${crypto.randomUUID().slice(0, 8)}-${i}`,
          id: menuItemId,
          menuItemId,
          nameAr: m.name_ar,
          nameEn: m.name_en,
          quantity: qty,
          ...(selectedVariant ? { selectedVariant } : {}),
          selectedAddons,
          notes: typeof l.notes === 'string' ? l.notes.slice(0, 300) : '',
          totalItemPrice: unitPrice,
        });
      }
      await tx.query('UPDATE gaming_sessions SET tab=$2, updated_at=NOW() WHERE id=$1', [req.params.id, JSON.stringify(pricedLines)]);
      const { rows: afterRows } = await tx.query('SELECT * FROM gaming_sessions WHERE id=$1', [req.params.id]);
      return toSession(afterRows[0]);
    });
    res.json(updated);
  } catch (e) { next(e); }
});

module.exports = router;
