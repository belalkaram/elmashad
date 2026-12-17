/**
 * Single source of truth for financial metrics (Batch 2.1 — D5).
 * Used by both server (/api/reports/*) and frontend (Dashboard, Reports, Sales).
 *
 * Definitions:
 * - Counted sale: status !== 'voided' && status !== 'cancelled'
 * - grossSales: sum(subtotal) of counted sales
 * - totalDiscounts: sum(discount + loyaltyDiscount) of counted sales
 * - netSales: sum(total) of counted sales (= grossSales - totalDiscounts when tax/service=0)
 * - cogs: sum(costTotal) of counted sales
 * - expenses: operating expenses (shift drawer expenses + manual treasury expenses; purchases excluded!)
 * - profit: netSales - cogs - expenses
 */

const toP = n => Math.round((Number(n) || 0) * 100);
const fromP = p => Math.round(p) / 100;

export function isCountedOrder(o) {
  return Boolean(o && o.status !== 'voided' && o.status !== 'cancelled');
}

/**
 * Determine whether a treasury_transactions row is an operating expense
 * (excludes purchases, supplier payments, sale reversals, and legacy credit rows).
 */
export function isOperatingTreasuryExpense(tr) {
  if (!tr) return false;
  if (tr.type !== 'expense') return false;
  if (tr.is_legacy || tr.isLegacy) return false;
  if (tr.order_id || tr.orderId) return false;
  if (tr.reversal_of || tr.reversalOf) return false;
  const cat = String(tr.category || '').toLowerCase();
  const ref = String(tr.reference_id || tr.referenceId || '').toLowerCase();
  if (cat === 'purchases' || cat === 'purchase' || cat === 'supplier_payment' || cat === 'suppliers' || cat === 'void' || cat === 'refund') {
    return false;
  }
  if (ref.startsWith('pur-') || ref.startsWith('sup-pay-')) {
    return false;
  }
  return true;
}

export function computeSalesMetrics(orders = [], treasuryRows = []) {
  let grossP = 0;
  let discountP = 0;
  let loyaltyDiscountP = 0;
  let netP = 0;
  let cogsP = 0;
  let cashP = 0;
  let instapayP = 0;
  let creditP = 0;
  let orderCount = 0;
  let voidCount = 0;
  let voidAmountP = 0;

  for (const o of orders) {
    if (!o) continue;
    if (!isCountedOrder(o)) {
      if (o.status === 'voided') {
        voidCount += 1;
        voidAmountP += toP(o.total);
      }
      continue;
    }
    orderCount += 1;
    const sub = toP(o.subtotal ?? o.total);
    const disc = toP(o.discount ?? 0);
    const loyDisc = toP(o.loyaltyDiscount ?? o.loyalty_discount ?? 0);
    const tot = toP(o.total);
    const cost = toP(o.costTotal ?? o.cost_total ?? 0);

    grossP += sub;
    discountP += disc;
    loyaltyDiscountP += loyDisc;
    netP += tot;
    cogsP += cost;

    const pm = String(o.paymentMethod ?? o.payment_method ?? 'cash').toLowerCase();
    if (pm === 'instapay' || pm === 'card') instapayP += tot;
    else if (pm === 'credit') creditP += tot;
    else cashP += tot;
  }

  let expensesP = 0;
  for (const tr of treasuryRows) {
    if (isOperatingTreasuryExpense(tr)) {
      expensesP += Math.abs(toP(tr.amount));
    }
  }

  const grossProfitP = netP - cogsP;
  const profitP = netP - cogsP - expensesP;

  return {
    orderCount,
    voidCount,
    voidAmount: fromP(voidAmountP),
    grossSales: fromP(grossP),
    discounts: fromP(discountP),
    loyaltyDiscounts: fromP(loyaltyDiscountP),
    totalDiscounts: fromP(discountP + loyaltyDiscountP),
    netSales: fromP(netP),
    cogs: fromP(cogsP),
    expenses: fromP(expensesP),
    grossProfit: fromP(grossProfitP),
    profit: fromP(profitP),
    paymentBreakdown: {
      cash: fromP(cashP),
      instapay: fromP(instapayP),
      credit: fromP(creditP),
    },
  };
}
