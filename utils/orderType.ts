import type { Order } from '../types';

export const ORDER_TYPES: Record<Order['type'], { ar: string; en: string }> = {
  'dine-in': { ar: 'صالة', en: 'Dine-in' },
  takeaway: { ar: 'تيك أواي', en: 'Takeaway' },
  customer: { ar: 'عميل', en: 'Customer' },
};

export const orderTypeLabel = (order: Pick<Order, 'type' | 'tableName'>, lang: 'ar' | 'en' = 'ar'): string => {
  const label = (ORDER_TYPES[order.type] ?? ORDER_TYPES.customer)[lang];
  return order.tableName ? `${label} · ${order.tableName}` : label;
};
