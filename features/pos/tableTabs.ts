// Table tabs: an open, unpaid bill on a table (same rules as the POS System project).
// Rounds of items are added as batches; the bill is then paid in full or split by items,
// moved to another table, or merged with another table's bill. Pure functions, no React, no I/O.
import type { CartItem, Table, TableTab, TableTabBatch } from '../../types';

export type TabResult<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T,>(value: T): TabResult<T> => ({ ok: true, value });
const fail = <T,>(error: string): TabResult<T> => ({ ok: false, error });

/** Two lines are "the same" when item, size, add-ons, note and unit price match. */
export const lineKey = (l: CartItem): string => {
  const addons = (l.selectedAddons ?? []).map(a => a.id).sort().join(',');
  return [l.id, l.selectedVariant?.id ?? '', addons, (l.notes ?? '').trim(), l.totalItemPrice].join('|');
};

/** Stored copy of a line: drops the picture (can be a large data URL) to keep the table record small. */
const slim = (l: CartItem): CartItem => ({ ...l, image: '' });

/** Same lines combined into one, keeping first-seen order. */
export const mergeLines = (lines: readonly CartItem[]): CartItem[] => {
  const out = new Map<string, CartItem>();
  for (const l of lines) {
    if (!(l.quantity > 0)) continue;
    const seen = out.get(lineKey(l));
    out.set(lineKey(l), seen ? { ...seen, quantity: seen.quantity + l.quantity } : { ...l });
  }
  return [...out.values()];
};

export const linesTotal = (lines: readonly CartItem[]): number =>
  lines.reduce((n, l) => n + Math.round(l.totalItemPrice * l.quantity * 100), 0) / 100;

export const hasTab = (t: Table | undefined | null): boolean => !!t?.tab?.batches.some(b => b.lines.length > 0);

/** Every line still unpaid on the table, combined. */
export const tabLines = (t: Table | undefined | null): CartItem[] => mergeLines((t?.tab?.batches ?? []).flatMap(b => b.lines));

/** Changes whenever the bill's content changes; used to notice an edit made on another device. */
export const tabSignature = (t: Table | undefined | null): string =>
  (t?.tab?.batches ?? []).map(b => `${b.id}:${b.lines.map(l => `${lineKey(l)}x${l.quantity}`).join(';')}`).join('/');

/** Add a round of items to the table (opens the tab if needed). */
export const sendToTable = (t: Table, lines: readonly CartItem[], now: string, batchId: string): TabResult<Table> => {
  const clean = mergeLines(lines).map(slim);
  if (clean.length === 0) return fail('empty');
  const tab: TableTab = t.tab ?? { openedAt: now, batches: [] };
  return ok({ ...t, status: 'occupied', tab: { ...tab, batches: [...tab.batches, { id: batchId, sentAt: now, lines: clean, status: 'pending' }] } });
};

export const setBatchStatus = (t: Table, batchId: string, status: TableTabBatch['status']): Table =>
  t.tab ? { ...t, tab: { ...t.tab, batches: t.tab.batches.map(b => (b.id === batchId ? { ...b, status } : b)) } } : t;

/** The table is empty again. `tab: null` (not a missing key) tells the server to clear it. */
export const freeTable = (t: Table): Table => ({ ...t, status: 'available', tab: null });

/** Move the whole bill to an empty table. Returns [from, to]. */
export const transferTab = (from: Table, to: Table): TabResult<[Table, Table]> => {
  if (from.id === to.id) return fail('same_table');
  if (!hasTab(from)) return fail('no_tab');
  if (to.status === 'occupied' || hasTab(to)) return fail('target_busy');
  return ok([freeTable(from), { ...to, status: 'occupied', tab: from.tab }]);
};

/** Merge `source`'s bill into `target`'s; `source` becomes empty. Returns [target, source]. */
export const mergeTabs = (target: Table, source: Table): TabResult<[Table, Table]> => {
  if (target.id === source.id) return fail('same_table');
  if (!hasTab(source)) return fail('no_tab');
  const st = source.tab!;
  const tt = target.tab ?? { openedAt: st.openedAt, batches: [] };
  const openedAt = tt.openedAt <= st.openedAt ? tt.openedAt : st.openedAt;
  return ok([{ ...target, status: 'occupied', tab: { openedAt, batches: [...tt.batches, ...st.batches] } }, freeTable(source)]);
};

/** Pick part of a bill: `picks[i]` is how much of `lines[i]` to take (0..quantity). */
export const takeLines = (lines: readonly CartItem[], picks: readonly number[]): TabResult<CartItem[]> => {
  const taken: CartItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const p = picks[i] ?? 0;
    if (!Number.isInteger(p) || p < 0 || p > lines[i].quantity) return fail('bad_quantity');
    if (p > 0) taken.push({ ...lines[i], quantity: p });
  }
  return taken.length ? ok(taken) : fail('nothing_selected');
};

/** Remove paid lines from the table's batches (oldest first). An empty tab frees the table. */
export const removeFromTab = (t: Table, paid: readonly CartItem[]): TabResult<Table> => {
  if (!t.tab) return fail('no_tab');
  const need = new Map(mergeLines(paid).map(l => [lineKey(l), l.quantity]));
  const batches: TableTabBatch[] = [];
  for (const b of t.tab.batches) {
    const lines: CartItem[] = [];
    for (const l of b.lines) {
      const used = Math.min(need.get(lineKey(l)) ?? 0, l.quantity);
      if (used > 0) need.set(lineKey(l), need.get(lineKey(l))! - used);
      if (l.quantity > used) lines.push({ ...l, quantity: l.quantity - used });
    }
    if (lines.length) batches.push({ ...b, lines });
  }
  if ([...need.values()].some(n => n > 0)) return fail('not_on_table');
  return ok(batches.length ? { ...t, status: 'occupied', tab: { ...t.tab, batches } } : freeTable(t));
};

/** Split an amount into `n` shares that add up exactly (the first shares carry the remainder). */
export const equalShares = (total: number, n: number): number[] => {
  const parts = Math.max(1, Math.floor(n));
  const minor = Math.round(total * 100);
  const base = Math.floor(minor / parts);
  const extra = minor - base * parts;
  return Array.from({ length: parts }, (_, i) => (base + (i < extra ? 1 : 0)) / 100);
};

/** The table a QR order came from: customers may type "3" for a table named "T-3". */
export const findTableByNumber = (tables: readonly Table[], typed: string | undefined): Table | undefined => {
  const norm = (s: string) => s.trim().toLowerCase().replace(/^t-/, '');
  return typed?.trim() ? tables.find(t => norm(t.name) === norm(typed)) : undefined;
};

export const TAB_ERRORS: Record<string, { ar: string; en: string }> = {
  empty: { ar: 'لا توجد أصناف لإضافتها للطاولة', en: 'No items to add to the table' },
  same_table: { ar: 'اختر طاولة أخرى', en: 'Choose another table' },
  no_tab: { ar: 'لا يوجد حساب مفتوح على الطاولة', en: 'This table has no open bill' },
  target_busy: { ar: 'الطاولة المختارة مشغولة', en: 'The chosen table is busy' },
  bad_quantity: { ar: 'كمية غير صحيحة', en: 'Invalid quantity' },
  nothing_selected: { ar: 'اختر الأصناف المطلوب دفعها', en: 'Select the items to pay for' },
  not_on_table: { ar: 'الأصناف المختارة غير موجودة على الطاولة', en: 'These items are not on the table' },
};
