import type { Order } from '../types';

export const ORDER_TYPES: Record<Order['type'], { ar: string; en: string }> = {
  'dine-in': { ar: 'صالة', en: 'Dine-in' },
  takeaway: { ar: 'تيك أواي', en: 'Takeaway' },
  customer: { ar: 'عميل', en: 'Customer' },
};

export const PAYMENT_METHODS: Record<string, { ar: string; en: string }> = {
  cash: { ar: 'نقدي', en: 'Cash' },
  instapay: { ar: 'InstaPay', en: 'InstaPay' },
  card: { ar: 'InstaPay', en: 'InstaPay' },
  credit: { ar: 'آجل', en: 'Credit' },
};

export const paymentMethodLabel = (method?: string | null, lang: 'ar' | 'en' = 'ar'): string => {
  const key = String(method || 'cash').toLowerCase();
  return (PAYMENT_METHODS[key] ?? { ar: key, en: key })[lang];
};

export const orderTypeLabel = (order: Pick<Order, 'type' | 'tableName'>, lang: 'ar' | 'en' = 'ar'): string => {
  const label = (ORDER_TYPES[order.type] ?? ORDER_TYPES.customer)[lang];
  return order.tableName ? `${label} · ${order.tableName}` : label;
};
