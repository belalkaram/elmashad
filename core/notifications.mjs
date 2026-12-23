// Catalogue of in-app notifications, shared by the server (who gets what) and the UI (labels, settings).
import { PAGES } from './modules.mjs';
import { scopeOf } from './permissions.mjs';

/**
 * Delivery modes, chosen per user and per type:
 *   off  – hidden for this user
 *   list – shown in the bell only
 *   push – shown in the bell and sent to the user's devices
 */
export const NOTIFICATION_MODES = ['off', 'list', 'push'];

// `needs` is the permission a user must hold over ALL records (an "own records only" scope is not enough).
export const NOTIFICATION_TYPES = [
  { id: 'qr_order', group: 'sales', ar: 'طلب QR جديد', en: 'New QR order', needs: ['pos', 'view'], feature: 'cap:qr.ordering', url: '/pos', mode: 'push' },
  { id: 'sale_new', group: 'sales', ar: 'كل فاتورة بيع جديدة', en: 'Every new sale', needs: ['sales_invoices', 'view'], url: '/invoices/sales', mode: 'off' },
  { id: 'sale_credit', group: 'sales', ar: 'بيع آجل', en: 'Credit sale', needs: ['sales_invoices', 'view'], url: '/customers', mode: 'push' },
  { id: 'sale_discount', group: 'sales', ar: 'خصم كبير (أكتر من 10%)', en: 'Large discount (over 10%)', needs: ['sales_invoices', 'view'], url: '/invoices/sales', mode: 'push' },
  { id: 'sale_void', group: 'sales', ar: 'إلغاء فاتورة بيع', en: 'Sale voided', needs: ['sales_invoices', 'view'], url: '/invoices/sales', mode: 'push' },
  { id: 'sale_payment', group: 'sales', ar: 'تغيير طريقة الدفع', en: 'Payment method changed', needs: ['sales_invoices', 'view'], url: '/invoices/sales', mode: 'push' },
  { id: 'price_drift', group: 'sales', ar: 'فرق سعر في فاتورة أوفلاين', en: 'Offline price difference', needs: ['sales_invoices', 'view'], url: '/invoices/sales', mode: 'push' },
  { id: 'table_void', group: 'sales', ar: 'إلغاء صنف من طاولة', en: 'Table item voided', needs: ['tables', 'void'], url: '/tables', mode: 'push' },

  { id: 'stock_low', group: 'stock', ar: 'صنف وصل لحد النقص أو خلص', en: 'Low or out of stock', needs: ['stock_movements', 'view'], url: '/inventory/shortage', mode: 'push' },
  { id: 'stock_count', group: 'stock', ar: 'فروق في الجرد', en: 'Stock count differences', needs: ['stock_movements', 'view'], url: '/inventory/movement', mode: 'push' },
  { id: 'stock_transfer', group: 'stock', ar: 'تحويل بين المخازن', en: 'Stock transfer', needs: ['stock_movements', 'view'], url: '/inventory/movement', mode: 'push' },
  { id: 'purchase_new', group: 'stock', ar: 'فاتورة شراء جديدة', en: 'New purchase', needs: ['purchases', 'view'], url: '/purchases', mode: 'push' },
  { id: 'purchase_void', group: 'stock', ar: 'إلغاء فاتورة شراء', en: 'Purchase voided', needs: ['purchases', 'view'], url: '/purchases', mode: 'push' },

  { id: 'shift_open', group: 'cash', ar: 'فتح وردية', en: 'Shift opened', needs: ['shifts', 'view'], url: '/pos/shifts', mode: 'push' },
  { id: 'shift_close', group: 'cash', ar: 'قفل وردية مظبوطة', en: 'Shift closed, balanced', needs: ['shifts', 'view'], url: '/pos/shifts', mode: 'push' },
  { id: 'shift_variance', group: 'cash', ar: 'عجز أو زيادة في الوردية', en: 'Shift shortage or surplus', needs: ['shifts', 'view'], url: '/pos/shifts', mode: 'push' },
  { id: 'cash_expense', group: 'cash', ar: 'مصروف من الدرج', en: 'Drawer expense', needs: ['shifts', 'view'], url: '/pos/shifts', mode: 'push' },
  { id: 'customer_collect', group: 'cash', ar: 'تحصيل من عميل', en: 'Customer payment', needs: ['treasury', 'view'], url: '/customers', mode: 'push' },
  { id: 'supplier_pay', group: 'cash', ar: 'سداد لمورد', en: 'Supplier payment', needs: ['treasury', 'view'], url: '/suppliers', mode: 'push' },
];

export const NOTIFICATION_GROUPS = [
  { id: 'sales', ar: 'المبيعات والطلبات', en: 'Sales & orders' },
  { id: 'stock', ar: 'المخزون والمشتريات', en: 'Stock & purchases' },
  { id: 'cash', ar: 'الورديات والفلوس', en: 'Shifts & cash' },
];

export const NOTIFICATION_TYPE_BY_ID = new Map(NOTIFICATION_TYPES.map(t => [t.id, t]));

/** The feature a type depends on: when the store has it switched off, the type cannot happen. */
export const featureOf = type => type.feature ?? `page:${PAGES.find(p => p.path === type.url).id}`;

export const typesForPermissions = permissions =>
  NOTIFICATION_TYPES.filter(t => scopeOf(permissions, t.needs[0], t.needs[1]) === 'all');

/** The user's saved choice for a type, or the catalogue's default. */
export const modeOf = (prefs, type) =>
  NOTIFICATION_MODES.includes(prefs?.modes?.[type.id]) ? prefs.modes[type.id] : type.mode;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Keeps only known types, valid modes and a complete, non-empty quiet period. */
export function sanitizePrefs(input) {
  const modes = {};
  for (const t of NOTIFICATION_TYPES) {
    const mode = input?.modes?.[t.id];
    if (NOTIFICATION_MODES.includes(mode)) modes[t.id] = mode;
  }
  const { from, to } = input?.quiet || {};
  const quiet = TIME.test(from) && TIME.test(to) && from !== to ? { from, to } : null;
  // Whether the device an operation was done on is notified too: yes, unless switched off.
  return { modes, quiet, ownDevice: input?.ownDevice !== false };
}

const CAIRO_TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Quiet hours are Cairo time and may cross midnight (23:00 to 08:00). */
export function isQuietNow(prefs, now = new Date()) {
  const quiet = prefs?.quiet;
  if (!quiet) return false;
  const time = CAIRO_TIME.format(now);
  return quiet.from < quiet.to
    ? time >= quiet.from && time < quiet.to
    : time >= quiet.from || time < quiet.to;
}
