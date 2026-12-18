/**
 * Shared pure discount helpers (Batch 2.2-2 — Q7 cashier 10% limit + piaster-exact split allocation).
 */

const toP = n => Math.round((Number(n) || 0) * 100);
const fromP = p => Math.round(p) / 100;

export const CASHIER_MAX_DISCOUNT_PCT = 10;

export function computeDiscountAmount(baseAmount, type, value) {
  const baseP = Math.max(0, toP(baseAmount));
  const v = Number(value || 0);
  if (!Number.isFinite(v) || v <= 0 || baseP === 0) return 0;
  if (type === 'percent') {
    const pct = Math.min(100, Math.max(0, v));
    return fromP(Math.min(baseP, Math.round((baseP * pct) / 100)));
  }
  return fromP(Math.min(baseP, toP(v)));
}

/**
 * Distribute an invoice-level discount proportionally across split amounts in integer piasters
 * so the parts sum EXACTLY to the original discount.
 */
export function allocateSplitDiscount(totalDiscount, splitSubtotals) {
  const discP = Math.max(0, toP(totalDiscount));
  const subPs = (splitSubtotals || []).map(s => Math.max(0, toP(s)));
  const totalSubP = subPs.reduce((a, b) => a + b, 0);
  if (discP === 0 || totalSubP === 0 || subPs.length === 0) {
    return subPs.map(() => 0);
  }
  const raw = subPs.map((sp, idx) => {
    const exact = (discP * sp) / totalSubP;
    const floored = Math.floor(exact);
    return { idx, floored, rem: exact - floored };
  });
  let leftover = discP - raw.reduce((a, r) => a + r.floored, 0);
  const byRem = [...raw].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  for (let i = 0; i < leftover; i++) {
    byRem[i % byRem.length].floored += 1;
  }
  return raw.map(r => fromP(r.floored));
}

export function exceedsCashierDiscountLimit(subtotal, totalManualDiscount) {
  const subP = toP(subtotal);
  const discP = toP(totalManualDiscount);
  if (discP <= 0) return false;
  if (subP <= 0) return true;
  const maxCashierP = Math.round((subP * CASHIER_MAX_DISCOUNT_PCT) / 100);
  return discP > maxCashierP;
}
