import type { NotificationPrefs } from '../core/notifications.mjs';
import {
  Category, MenuItem, Order, InventoryItem, Warehouse, StockMovement,
  Customer, Supplier, Purchase, TreasuryTransaction, Employee,
  AttendanceRecord, Loan, Shift, AppSettings, Notification, Table, Floor,
  GamingDevice, GamingSession, CustomerOrder
} from '../types';
import type { StoreConfig } from '../core/modules.mjs';
import type { CatalogResource, PermissionSet, RoleDefinition } from '../core/permissions.mjs';

const BASE = '/api';

export interface PushDevice {
  id: string;
  deviceName: string;
  createdAt: string;
  lastSeenAt: string;
  lastReceivedAt: string | null;
  lastConfirmedAt: string | null;
  lastError: string | null;
}
export interface PushStatus {
  configured: boolean;
  publicKey: string | null;
  device: PushDevice | null;
  devices: PushDevice[];
}
export interface PushDelivery { id: string; sentAt: string; receivedAt: string | null; seenAt: string | null; error: string | null }
export interface PushTeamMember { id: string; name: string; devices: number; confirmed: number }

/** The super admin closed the store or the section this write belongs to. */
export class FeatureBlockedError extends Error {
  status = 403;
  code = 'FEATURE_BLOCKED';
  isNetworkError = false;
  constructor(message?: string) {
    super(message);
    this.name = 'FeatureBlockedError';
  }
}

export class ApiError extends Error {
  status?: number;
  code?: string;
  isNetworkError: boolean;
  constructor(message: string, opts?: { status?: number; code?: string; isNetworkError?: boolean }) {
    super(message);
    this.name = 'ApiError';
    this.status = opts?.status;
    this.code = opts?.code;
    this.isNetworkError = Boolean(opts?.isNetworkError);
  }
}

async function http<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch {
    throw new ApiError(
      navigator.onLine
        ? 'تعذر الاتصال بالسيرفر. تأكد من تشغيل الباك اند وقاعدة البيانات.'
        : 'لا يوجد اتصال بالإنترنت. سيتم استخدام البيانات المحفوظة إن وجدت.',
      { isNetworkError: true }
    );
  }
  if (!res.ok) {
    const err = await res.text();
    let body: { code?: string; error?: string } = {};
    try { body = JSON.parse(err); } catch { /* not JSON */ }
    if (res.status === 403 && (body.code === 'STORE_CLOSED' || body.code === 'FEATURE_DISABLED')) {
      throw new FeatureBlockedError(body.error);
    }
    if (res.status === 401) {
      throw new ApiError('انتهت الجلسة أو غير مصرح بالدخول.', { status: 401, code: body.code });
    }
    if (res.status === 403) {
      throw new ApiError('غير مصرح لك بالدخول لهذه الصفحة.', { status: 403, code: body.code });
    }
    if (res.status >= 500) {
      throw new ApiError('حدث خطأ أثناء جلب البيانات من قاعدة البيانات.', { status: res.status, code: body.code });
    }
    throw new ApiError(body.error || `HTTP ${res.status}: ${err}`, { status: res.status, code: body.code });
  }
  return res.json();
}

const get = <T>(path: string) => http<T>(path);
const post = <T>(path: string, body: unknown) => http<T>(path, { method: 'POST', body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => http<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const del = <T>(path: string) => http<T>(path, { method: 'DELETE' });

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  role: string;
  roleNameAr?: string;
  roleNameEn?: string;
  homePath?: string;
  employeeId?: string | null;
  permissions?: PermissionSet;
  hideCosts?: boolean;
  ownShiftOnly?: boolean;
  isCustomizedRole?: boolean;
}

export interface ManagedUserAccount {
  id: string;
  username: string;
  name: string;
  role: string;
  employeeId?: string | null;
  isActive: boolean;
  locked: boolean;
  lastLoginAt?: string | null;
}

export interface SaleRequestPayload {
  id: string;
  orderNumber: string;
  createdAt?: string;
  source: 'pos' | 'table' | 'split' | 'gaming';
  lines?: Array<{
    lineId?: string;
    menuItemId: string;
    variantId?: string;
    addonIds?: string[];
    quantity: number;
    note?: string;
    unitPriceShown?: number;
  }>;
  payment: { method: 'cash' | 'instapay' | 'credit'; received?: number };
  customerId?: string;
  orderType?: 'takeaway' | 'dine-in' | 'dine_in' | 'delivery' | 'gaming';
  discount?: number;
  discountType?: 'fixed' | 'percent';
  discountValue?: number;
  discountReason?: string;
  loyalty?: {
    redeemPoints?: number;
    rulesVersion?: number;
    clientLoyaltyDiscount?: number;
  };
  table?: { id: string; name?: string; signature?: string; split?: boolean };
  gamingSessionId?: string;
  endTime?: string;
  shiftId: string;
}

export interface PartyLedgerEntry {
  id: string;
  kind: string;
  amount: number;
  balanceAfter: number;
  referenceId?: string;
  note?: string;
  userId?: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId?: string;
  username?: string;
  role?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export const api = {
  health: () => get<{ ok: boolean; timestamp: string }>('/health'),

  features: {
    get: () => get<{ version: number; config: StoreConfig }>('/features'),
  },

  auth: {
    login: (username: string, password: string) =>
      post<{ ok: boolean; user: AuthUser }>('/auth/login', { username, password }),
    logout: () => post<{ ok: boolean }>('/auth/logout', {}),
    me: () => get<{ ok: boolean; user: AuthUser }>('/auth/me'),
    changePassword: (currentPassword: string, newPassword: string) =>
      put<{ ok: boolean }>('/auth/password', { currentPassword, newPassword }),
  },

  auditLogs: {
    list: (limit = 200) => get<AuditLogEntry[]>(`/audit-logs?limit=${limit}`),
  },

  roles: {
    list: () => get<{ roles: RoleDefinition[]; catalog: CatalogResource[] }>('/roles'),
    create: (d: Partial<RoleDefinition>) => post<RoleDefinition>('/roles', d),
    update: (slug: string, d: Partial<RoleDefinition>) => put<RoleDefinition>(`/roles/${slug}`, d),
    reset: (slug: string) => post<RoleDefinition>(`/roles/${slug}/reset`, {}),
    remove: (slug: string) => del<{ ok: boolean }>(`/roles/${slug}`),
    users: () => get<ManagedUserAccount[]>('/roles/users'),
    unlockUser: (id: string) => post<{ ok: boolean }>(`/roles/users/${id}/unlock`, {}),
  },

  public: {
    getMenu: () =>
      get<{
        categories: Category[];
        menuItems: MenuItem[];
        tables: Table[];
        settings: Partial<AppSettings>;
      }>('/public/menu'),
    getOrderByToken: (token: string) => get<CustomerOrder | null>(`/public/orders/${encodeURIComponent(token)}`),
    createOrder: (d: Partial<CustomerOrder> & { items: unknown[] }) => post<CustomerOrder>('/public/orders', d),
    updateOrder: (id: string, d: { sessionToken: string; items: unknown[] }) =>
      put<CustomerOrder>(`/public/orders/${encodeURIComponent(id)}`, d),
  },

  categories: {
    list: () => get<Category[]>('/categories'),
    create: (d: Category) => post<Category>('/categories', d),
    update: (d: Category) => put<Category>(`/categories/${d.id}`, d),
    remove: (id: string) => del<void>(`/categories/${id}`),
  },

  menu: {
    list: () => get<MenuItem[]>('/menu'),
    create: (d: MenuItem) => post<MenuItem>('/menu', d),
    update: (d: MenuItem) => put<MenuItem>(`/menu/${d.id}`, d),
    remove: (id: string) => del<void>(`/menu/${id}`),
    setAvailability: (id: string, available: boolean) => put<{ id: string; available: boolean }>(`/menu/${encodeURIComponent(id)}/availability`, { available }),
  },

  orders: {
    list: () => get<Order[]>('/orders'),
    updateKitchenStatus: (id: string, kitchenStatus: 'pending' | 'preparing' | 'ready' | 'served') =>
      put<Order>(`/orders/${id}/kitchen-status`, { kitchenStatus }),
  },

  sales: {
    create: (d: SaleRequestPayload) => post<Order & { stockWarnings?: unknown[] }>('/sales', d),
    void: (id: string, d: { reason: string; restock?: boolean; shiftId?: string }) =>
      post<{ ok: boolean; id: string; status: string; voidReason: string; voidedAt: string }>(`/sales/${id}/void`, d),
    changePaymentMethod: (id: string, d: { paymentMethod: 'cash' | 'instapay' | 'credit'; customerId?: string }) =>
      post<{ ok: boolean; id: string; paymentMethod: string; customerId?: string | null }>(`/sales/${id}/payment-method`, d),
  },

  cash: {
    expense: (d: { id?: string; shiftId: string; amount: number; note: string }) =>
      post<{ ok: boolean; id: string; shiftId: string; amount: number; note: string; date: string }>('/cash/expense', d),
  },

  warehouses: {
    list: () => get<Warehouse[]>('/warehouses'),
    create: (d: Warehouse) => post<Warehouse>('/warehouses', d),
    update: (d: Warehouse) => put<Warehouse>(`/warehouses/${d.id}`, d),
    remove: (id: string) => del<void>(`/warehouses/${id}`),
  },

  inventory: {
    list: () => get<InventoryItem[]>('/inventory'),
    create: (d: InventoryItem) => post<InventoryItem>('/inventory', d),
    update: (d: InventoryItem) => put<InventoryItem>(`/inventory/${d.id}`, d),
    remove: (id: string) => del<void>(`/inventory/${id}`),
  },

  stockMovements: {
    list: () => get<StockMovement[]>('/stock-movements'),
    create: (d: StockMovement) => post<StockMovement>('/stock-movements', d),
    remove: (id: string) => del<void>(`/stock-movements/${id}`),
  },

  customers: {
    list: () => get<Customer[]>('/customers'),
    create: (d: Customer) => post<Customer>('/customers', d),
    update: (d: Customer) => put<Customer>(`/customers/${d.id}`, d),
    remove: (id: string) => del<void>(`/customers/${id}`),
    collect: (id: string, d: { id?: string; amount: number; paymentMethod: 'cash' | 'instapay'; shiftId?: string; note?: string }) =>
      post<{ ok: boolean; id: string; customerId: string; amount: number; paymentMethod: string; balance: number }>(`/customers/${id}/collect`, d),
    statement: (id: string) => get<{ customer: Customer; entries: PartyLedgerEntry[] }>(`/customers/${id}/statement`),
  },

  suppliers: {
    list: () => get<Supplier[]>('/suppliers'),
    create: (d: Supplier) => post<Supplier>('/suppliers', d),
    update: (d: Supplier) => put<Supplier>(`/suppliers/${d.id}`, d),
    remove: (id: string) => del<void>(`/suppliers/${id}`),
    pay: (id: string, d: { id?: string; amount: number; paymentMethod: 'cash' | 'instapay'; shiftId?: string; note?: string }) =>
      post<{ ok: boolean; id: string; supplierId: string; amount: number; paymentMethod: string; balance: number }>(`/suppliers/${id}/pay`, d),
    statement: (id: string) => get<{ supplier: Supplier; entries: PartyLedgerEntry[] }>(`/suppliers/${id}/statement`),
  },

  purchases: {
    list: () => get<Purchase[]>('/purchases'),
    create: (d: Omit<Purchase, 'status' | 'voidReason' | 'voidedAt'>) => post<Purchase>('/purchases', d),
    void: (id: string, reason: string) =>
      post<{ ok: boolean; id: string; status: string; voidReason: string }>(`/purchases/${id}/void`, { reason }),
  },

  stock: {
    transfer: (d: { id?: string; itemId: string; fromWarehouseId: string; toWarehouseId: string; quantity: number; note?: string }) =>
      post<{ ok: boolean; id: string; itemId: string; warehouseQuantities: Record<string, number> }>('/stock/transfer', d),
    count: (d: { id?: string; warehouseId: string; reason: string; items: Array<{ itemId: string; actualQuantity: number }> }) =>
      post<{ ok: boolean; id: string; adjustments: unknown[] }>('/stock/count', d),
  },

  treasury: {
    list: () => get<TreasuryTransaction[]>('/treasury'),
    summary: () => get<{ cashBalance: number; instapayBalance: number }>('/treasury/summary'),
    create: (d: TreasuryTransaction) => post<TreasuryTransaction>('/treasury', d),
    update: (d: TreasuryTransaction) => put<TreasuryTransaction>(`/treasury/${d.id}`, d),
    remove: (id: string) => del<void>(`/treasury/${id}`),
  },

  employees: {
    list: () => get<Employee[]>('/employees'),
    create: (d: Employee) => post<Employee>('/employees', d),
    update: (d: Employee) => put<Employee>(`/employees/${d.id}`, d),
    remove: (id: string) => del<void>(`/employees/${id}`),
  },

  attendance: {
    list: () => get<AttendanceRecord[]>('/attendance'),
    create: (d: AttendanceRecord) => post<AttendanceRecord>('/attendance', d),
    update: (d: AttendanceRecord) => put<AttendanceRecord>(`/attendance/${d.id}`, d),
    remove: (id: string) => del<void>(`/attendance/${id}`),
  },

  loans: {
    list: () => get<Loan[]>('/loans'),
    create: (d: Loan) => post<Loan>('/loans', d),
    remove: (id: string) => del<void>(`/loans/${id}`),
  },

  shifts: {
    list: () => get<Shift[]>('/shifts'),
    open: (d: { id?: string; startBalance: number; startTime?: string }) => post<Shift>('/shifts/open', d),
    close: (id: string, d: { actualBalance: number; endTime?: string }) =>
      post<Shift & { cashSales: number; instapaySales: number; creditSales: number; collections: number; expenses: number; voids: number }>(`/shifts/${id}/close`, d),
  },

  settings: {
    get: () => get<AppSettings>('/settings'),
    update: (d: AppSettings) => post<AppSettings>('/settings', d),
  },

  reports: {
    summary: (from: string, to: string) => get<any>(`/reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    sales: (from: string, to: string) => get<any>(`/reports/sales?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    items: (from: string, to: string) => get<any[]>(`/reports/items?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    hours: (from: string, to: string) => get<any[]>(`/reports/hours?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    cashiers: (from: string, to: string) => get<any[]>(`/reports/cashiers?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    shifts: (from: string, to: string) => get<any[]>(`/reports/shifts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    profit: (from: string, to: string) => get<any>(`/reports/profit?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  },

  loyalty: {
    getSettings: () => get<any>('/loyalty/settings'),
    updateSettings: (d: any) => put<any>('/loyalty/settings', d),
    listRules: () => get<any[]>('/loyalty/rules'),
    createRule: (d: any) => post<any>('/loyalty/rules', d),
    updateRule: (id: string, d: any) => put<any>(`/loyalty/rules/${encodeURIComponent(id)}`, d),
    listGroups: () => get<any[]>('/loyalty/groups'),
    saveGroup: (d: any) => post<any>('/loyalty/groups', d),
    quote: (d: any) => post<any>('/loyalty/quote', d),
    report: () => get<any>('/loyalty/report'),
    getCustomerPoints: (id: string) => get<any>(`/customers/${encodeURIComponent(id)}/points`),
    adjustCustomerPoints: (id: string, d: { points: number; reason: string; type?: 'adjust' | 'opening' }) =>
      post<any>(`/customers/${encodeURIComponent(id)}/points/adjust`, d),
  },

  notifications: {
    list: () => get<Notification[]>('/notifications'),
    markRead: (id: string) => put<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}`, {}),
    markAllRead: () => put<{ ok: boolean }>('/notifications/read-all', {}),
    clear: () => del<{ ok: boolean }>('/notifications'),
    prefs: () => get<NotificationPrefs>('/notifications/prefs'),
    savePrefs: (d: NotificationPrefs) => put<NotificationPrefs>('/notifications/prefs', d),
  },

  push: {
    // POST because the endpoint is a private address that must not end up in URLs and logs.
    status: (endpoint?: string) => post<PushStatus>('/push/status', { endpoint }),
    subscribe: (d: { endpoint?: string; keys?: Record<string, string>; deviceName: string }) => post<PushDevice>('/push/subscribe', d),
    removeDevice: (id: string) => del<{ ok: boolean }>(`/push/devices/${encodeURIComponent(id)}`),
    test: (deviceId: string) => post<{ id: string; ok: boolean; error: string | null }>('/push/test', { deviceId }),
    delivery: (id: string) => get<PushDelivery>(`/push/deliveries/${encodeURIComponent(id)}`),
    confirm: (id: string, seen: boolean) => post<{ ok: boolean }>(`/push/deliveries/${encodeURIComponent(id)}/confirm`, { seen }),
    team: () => get<PushTeamMember[]>('/push/team'),
  },

  tables: {
    list: () => get<Table[]>('/tables'),
    create: (d: Table) => post<Table>('/tables', d),
    update: (d: Table) => put<Table>(`/tables/${d.id}`, d),
    voidLine: (tableId: string, lineId: string, reason: string) => post<Table>(`/tables/${tableId}/void-line`, { lineId, reason }),
    transfer: (fromId: string, toId: string, mode: 'transfer' | 'merge' = 'transfer') => post<{ from: Table; to: Table }>('/tables/transfer', { fromId, toId, mode }),
    remove: (id: string) => del<void>(`/tables/${id}`),
    saveLayoutBatch: (tables: Partial<Table>[]) => put<{ ok: boolean; tables: Table[] }>('/tables/layout/batch', { tables }),
  },

  floors: {
    list: () => get<Floor[]>('/tables/floors'),
    create: (d: Partial<Floor> & { nameAr: string; nameEn?: string }) => post<Floor>('/tables/floors', d),
    update: (d: Floor) => put<Floor>(`/tables/floors/${d.id}`, d),
    remove: (id: string) => del<{ ok: boolean; movedTablesTo?: string }>(`/tables/floors/${id}`),
  },

  gaming: {
    listDevices: () => get<GamingDevice[]>('/gaming/devices'),
    createDevice: (d: GamingDevice) => post<GamingDevice>('/gaming/devices', d),
    updateDevice: (d: GamingDevice) => put<GamingDevice>(`/gaming/devices/${d.id}`, d),
    removeDevice: (id: string) => del<void>(`/gaming/devices/${id}`),
    listSessions: () => get<GamingSession[]>('/gaming/sessions'),
    createSession: (d: GamingSession) => post<GamingSession>('/gaming/sessions', d),
    updateSession: (d: GamingSession) => put<GamingSession>(`/gaming/sessions/${d.id}`, d),
    updateSessionTab: (id: string, lines: any[]) => put<GamingSession>(`/gaming/sessions/${id}/tab`, { lines }),
  },

  devices: {
    register: (deviceKey: string, label?: string) =>
      post<{ deviceKey: string; code: string; label: string; lastSequence: number }>('/devices/register', { deviceKey, label }),
    list: () => get<Array<{ deviceKey: string; code: string; label: string }>>('/devices'),
  },

  /** Several GET endpoints in one round trip (see server/routes/batch.js). */
  batch: (paths: string[]) =>
    post<{ results: Record<string, { status: number; body: unknown }> }>('/batch', { paths }).then(r => r.results),

  sync: {
    pull: (since: string) => get<Record<string, unknown[]>>(`/sync/pull?since=${encodeURIComponent(since)}`),
    push: (queue: SyncQueueItem[]) => post<{ processed: number }>('/sync/push', { queue }),
  },

  customerOrders: {
    list: () => get<CustomerOrder[]>('/customer-orders'),
    getBySession: (token: string) => get<CustomerOrder | null>(`/customer-orders/session/${token}`),
    create: (d: Partial<CustomerOrder>) => post<CustomerOrder>('/customer-orders', d),
    update: (id: string, d: Partial<CustomerOrder>) => put<CustomerOrder>(`/customer-orders/${id}`, d),
    remove: (id: string) => del<void>(`/customer-orders/${id}`),
  },
};

export interface SyncQueueItem {
  id: string;
  recordKey?: string;
  entity: string;
  operation: 'create' | 'update' | 'delete';
  data: unknown;
  timestamp: number;
  retries: number;
  status?: 'pending' | 'needs_review';
  lastError?: string;
  lastStatus?: number;
  lastCode?: string;
  failedAt?: number;
}

export function isOnline(): boolean {
  return navigator.onLine;
}
