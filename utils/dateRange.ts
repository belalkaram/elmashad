
// Local-calendar date helpers for filters. Keys are 'YYYY-MM-DD' in the user's local time zone.
// An empty from/to means "no limit" (all time).

export interface DateRange {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

const localKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayKey = () => localKey(new Date());

export const addDaysToKey = (key: string, days: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return localKey(new Date(y, m - 1, d + days));
};

/** Converts an ISO timestamp, a Date, or a 'YYYY-MM-DD' string into a local 'YYYY-MM-DD' key. */
export const toDateKey = (value?: string | Date | null): string => {
  if (!value) return '';
  if (value instanceof Date) return isNaN(value.getTime()) ? '' : localKey(value);
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d.getTime()) ? s.slice(0, 10) : localKey(d);
};

export const isInRange = (value: string | Date | null | undefined, range: DateRange): boolean => {
  if (!range.from && !range.to) return true;
  const key = toDateKey(value);
  if (!key) return false;
  if (range.from && key < range.from) return false;
  if (range.to && key > range.to) return false;
  return true;
};

export const lastNDays = (n: number): DateRange => {
  const today = todayKey();
  return { from: addDaysToKey(today, -(Math.max(1, n) - 1)), to: today };
};

export const formatDateKey = (key: string, locale = 'ar-EG') => {
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export interface DatePreset {
  id: string;
  label: string;
  range: () => DateRange;
}

export const DATE_PRESETS: DatePreset[] = [
  { id: 'all', label: 'كل الفترات', range: () => ({ from: '', to: '' }) },
  { id: 'today', label: 'اليوم', range: () => { const t = todayKey(); return { from: t, to: t }; } },
  { id: 'yesterday', label: 'أمس', range: () => { const y = addDaysToKey(todayKey(), -1); return { from: y, to: y }; } },
  { id: 'last3', label: 'آخر 3 أيام', range: () => lastNDays(3) },
  { id: 'last7', label: 'آخر 7 أيام', range: () => lastNDays(7) },
  { id: 'last30', label: 'آخر 30 يوم', range: () => lastNDays(30) },
  {
    id: 'month', label: 'هذا الشهر',
    range: () => {
      const now = new Date();
      return { from: localKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: todayKey() };
    },
  },
  {
    id: 'lastMonth', label: 'الشهر الماضي',
    range: () => {
      const now = new Date();
      return {
        from: localKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        to: localKey(new Date(now.getFullYear(), now.getMonth(), 0)),
      };
    },
  },
  { id: 'year', label: 'هذه السنة', range: () => ({ from: `${new Date().getFullYear()}-01-01`, to: todayKey() }) },
];
