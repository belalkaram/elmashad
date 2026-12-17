// Shared pure table tab helpers (used by both frontend and backend).

const ok = value => ({ ok: true, value });
const fail = error => ({ ok: false, error });

/** Two lines are "the same" when item, size, add-ons, note and unit price match. */
export const lineKey = l => {
  const addons = (l.selectedAddons ?? []).map(a => a.id).sort().join(',');
  return [l.id, l.selectedVariant?.id ?? '', addons, (l.notes ?? '').trim(), l.totalItemPrice].join('|');
};

const slim = l => ({ ...l, image: '' });

export const mergeLines = lines => {
  const out = new Map();
  for (const l of lines) {
    if (!(l.quantity > 0)) continue;
    const k = lineKey(l);
    const seen = out.get(k);
    const incomingParts = Array.isArray(l.lineIds) && l.lineIds.length > 0
      ? l.lineIds.map(p => ({ lineId: p.lineId, quantity: p.quantity }))
      : (l.lineId ? [{ lineId: l.lineId, quantity: l.quantity }] : []);
    if (seen) {
      const prevParts = Array.isArray(seen.lineIds) && seen.lineIds.length > 0
        ? seen.lineIds
        : (seen.lineId ? [{ lineId: seen.lineId, quantity: seen.quantity }] : []);
      const combinedParts = [...prevParts, ...incomingParts];
      out.set(k, {
        ...seen,
        quantity: seen.quantity + l.quantity,
        ...(combinedParts.length > 0 ? { lineId: combinedParts[0].lineId, lineIds: combinedParts } : {}),
      });
    } else {
      out.set(k, {
        ...l,
        ...(incomingParts.length > 1 ? { lineId: incomingParts[0].lineId, lineIds: incomingParts } : {}),
      });
    }
  }
  return [...out.values()];
};

export const linesTotal = lines =>
  lines.reduce((n, l) => n + Math.round(l.totalItemPrice * l.quantity * 100), 0) / 100;

export const hasTab = t => !!t?.tab?.batches?.some(b => (b.lines ?? []).some(l => !l.voided && l.quantity > 0));

export const tabLines = t => mergeLines((t?.tab?.batches ?? []).flatMap(b => (b.lines ?? []).filter(l => !l.voided)));

export const tabSignature = t =>
  (t?.tab?.batches ?? []).map(b => `${b.id}:${(b.lines ?? []).filter(l => !l.voided).map(l => `${lineKey(l)}x${l.quantity}`).join(';')}`).join('/');

export const sendToTable = (t, lines, now, batchId) => {
  const clean = mergeLines(lines).map((l, idx) => {
    const base = slim(l);
    delete base.lineIds;
    return { ...base, lineId: base.lineId || `${batchId}:${idx}` };
  });
  if (clean.length === 0) return fail('empty');
  const tab = t.tab ?? { openedAt: now, batches: [] };
  return ok({ ...t, status: 'occupied', tab: { ...tab, batches: [...tab.batches, { id: batchId, sentAt: now, lines: clean, status: 'pending' }] } });
};

export const setBatchStatus = (t, batchId, status) =>
  t.tab ? { ...t, tab: { ...t.tab, batches: t.tab.batches.map(b => (b.id === batchId ? { ...b, status } : b)) } } : t;

export const freeTable = t => ({ ...t, status: 'available', tab: null });

export const transferTab = (from, to) => {
  if (from.id === to.id) return fail('same_table');
  if (!hasTab(from)) return fail('no_tab');
  if (to.status === 'occupied' || hasTab(to)) return fail('target_busy');
  return ok([freeTable(from), { ...to, status: 'occupied', tab: from.tab }]);
};

export const mergeTabs = (target, source) => {
  if (target.id === source.id) return fail('same_table');
  if (!hasTab(source)) return fail('no_tab');
  const st = source.tab;
  const tt = target.tab ?? { openedAt: st.openedAt, batches: [] };
  const openedAt = tt.openedAt <= st.openedAt ? tt.openedAt : st.openedAt;
  return ok([{ ...target, status: 'occupied', tab: { openedAt, batches: [...tt.batches, ...st.batches] } }, freeTable(source)]);
};

export const takeLines = (lines, picks) => {
  const taken = [];
  for (let i = 0; i < lines.length; i++) {
    const p = picks[i] ?? 0;
    if (!Number.isInteger(p) || p < 0 || p > lines[i].quantity) return fail('bad_quantity');
    if (p > 0) taken.push({ ...lines[i], quantity: p });
  }
  return taken.length ? ok(taken) : fail('nothing_selected');
};

export const removeFromTab = (t, paid) => {
  if (!t?.tab) return fail('no_tab');
  const need = new Map(mergeLines(paid).map(l => [lineKey(l), l.quantity]));
  const batches = [];
  for (const b of t.tab.batches ?? []) {
    const lines = [];
    for (const l of b.lines ?? []) {
      const used = Math.min(need.get(lineKey(l)) ?? 0, l.quantity);
      if (used > 0) need.set(lineKey(l), need.get(lineKey(l)) - used);
      if (l.quantity > used) lines.push({ ...l, quantity: l.quantity - used });
    }
    if (lines.length) batches.push({ ...b, lines });
  }
  if ([...need.values()].some(n => n > 0)) return fail('not_on_table');
  return ok(batches.length ? { ...t, status: 'occupied', tab: { ...t.tab, batches } } : freeTable(t));
};

export const billedLineKey = l => {
  const addons = (l.selectedAddons ?? []).map(a => a.id).sort().join(',');
  return [l.menuItemId || l.id, l.selectedVariant?.id ?? '', addons, (l.notes ?? '').trim(), Number(l.totalItemPrice || 0)].join('|');
};

export const removeBilledLinesFromTab = (t, billedItems) => {
  if (!t?.tab) return fail('no_tab');
  const needById = new Map();
  const needByKey = new Map();
  for (const l of billedItems || []) {
    if (!(l.quantity > 0)) continue;
    if (l.lineId) {
      needById.set(l.lineId, (needById.get(l.lineId) ?? 0) + l.quantity);
    } else {
      const k = billedLineKey(l);
      needByKey.set(k, (needByKey.get(k) ?? 0) + l.quantity);
    }
  }
  const batches = [];
  for (const b of t.tab.batches ?? []) {
    const lines = [];
    for (const l of b.lines ?? []) {
      let rem = l.quantity;
      if (l.lineId && needById.has(l.lineId)) {
        const used = Math.min(needById.get(l.lineId), rem);
        needById.set(l.lineId, needById.get(l.lineId) - used);
        rem -= used;
      }
      if (rem > 0 && needByKey.size > 0) {
        const k = billedLineKey(l);
        const used = Math.min(needByKey.get(k) ?? 0, rem);
        if (used > 0) needByKey.set(k, needByKey.get(k) - used);
        rem -= used;
      }
      if (rem > 0) lines.push({ ...l, quantity: rem });
    }
    if (lines.length) batches.push({ ...b, lines });
  }
  if ([...needById.values()].some(n => n > 0) || [...needByKey.values()].some(n => n > 0)) {
    return fail('not_on_table');
  }
  return ok(batches.length ? { ...t, status: 'occupied', tab: { ...t.tab, batches } } : freeTable(t));
};

export const equalShares = (total, n) => {
  const parts = Math.max(1, Math.floor(n));
  const minor = Math.round(total * 100);
  const base = Math.floor(minor / parts);
  const extra = minor - base * parts;
  return Array.from({ length: parts }, (_, i) => (base + (i < extra ? 1 : 0)) / 100);
};

export const findTableByNumber = (tables, typed) => {
  const norm = s => s.trim().toLowerCase().replace(/^t-/, '');
  return typed?.trim() ? tables.find(t => norm(t.name) === norm(typed)) : undefined;
};

export const TAB_ERRORS = {
  empty: { ar: 'لا توجد أصناف لإضافتها للطاولة', en: 'No items to add to the table' },
  same_table: { ar: 'اختر طاولة أخرى', en: 'Choose another table' },
  no_tab: { ar: 'لا يوجد حساب مفتوح على الطاولة', en: 'This table has no open bill' },
  target_busy: { ar: 'الطاولة المختارة مشغولة', en: 'The chosen table is busy' },
  bad_quantity: { ar: 'كمية غير صحيحة', en: 'Invalid quantity' },
  nothing_selected: { ar: 'اختر الأصناف المطلوب دفعها', en: 'Select the items to pay for' },
  not_on_table: { ar: 'الأصناف المختارة غير موجودة على الطاولة', en: 'These items are not on the table' },
};
