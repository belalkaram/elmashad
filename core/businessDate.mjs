/**
 * Shared Cairo business-day helpers (Q5: Africa/Cairo timezone, day starts at 06:00).
 * Used identically by both server (Node) and browser (React).
 */

const CAIRO_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

function getCairoParts(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    return getCairoParts(new Date());
  }
  const parts = CAIRO_FMT.formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  return { year, month, day, hour };
}

/**
 * Add or subtract calendar days from a `YYYY-MM-DD` string without DST drift.
 */
export function addBusinessDays(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + Number(deltaDays || 0)));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Return the `YYYY-MM-DD` business date in Africa/Cairo with 06:00 cutoff.
 * Example: 2026-12-17T01:30:00+02:00 -> '2026-12-16'.
 */
export function businessDate(input = new Date()) {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const { year, month, day, hour } = getCairoParts(input);
  const cal = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return hour < 6 ? addBusinessDays(cal, -1) : cal;
}

/**
 * Return the integer hour (0..23) in Africa/Cairo timezone.
 */
export function cairoHour(input = new Date()) {
  return getCairoParts(input).hour;
}
