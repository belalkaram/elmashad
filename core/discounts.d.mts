export const CASHIER_MAX_DISCOUNT_PCT: number;
export function computeDiscountAmount(baseAmount: number, type: 'percent' | 'fixed', value: number): number;
export function allocateSplitDiscount(totalDiscount: number, splitSubtotals: number[]): number[];
export function exceedsCashierDiscountLimit(subtotal: number, totalManualDiscount: number): boolean;
