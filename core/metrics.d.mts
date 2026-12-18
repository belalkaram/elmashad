export interface SalesMetrics {
  orderCount: number;
  voidCount: number;
  voidAmount: number;
  grossSales: number;
  discounts: number;
  loyaltyDiscounts: number;
  totalDiscounts: number;
  netSales: number;
  cogs: number;
  expenses: number;
  grossProfit: number;
  profit: number;
  paymentBreakdown: {
    cash: number;
    instapay: number;
    credit: number;
  };
}

export function isCountedOrder(o: any): boolean;
export function isOperatingTreasuryExpense(tr: any): boolean;
export function computeSalesMetrics(orders?: any[], treasuryRows?: any[]): SalesMetrics;
