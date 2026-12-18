import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import {
  MenuItem, Order, InventoryItem, Employee, AppSettings, AttendanceRecord,
  Loan, Purchase, Warehouse, Customer, Supplier, TreasuryTransaction,
  StockMovement, Notification, Category, Shift, Table, Floor, GamingDevice, GamingSession,
  CustomerOrder
} from '../types';
import { api, isOnline, ApiError, SaleRequestPayload, PartyLedgerEntry } from '../services/api';
import { notify } from '../store/toastStore';
import { useAuth } from './AuthContext';
import {
  getAllOfflineData, saveAllToOfflineDB,
  idbPut, idbDelete, idbGetAll, idbClear
} from '../services/offlineDB';
import { tabSignature } from '../features/pos/tableTabs';
import {
  buildSalePayloadFromOrder,
  mergeServerAndQueuedOrders,
  filterOrdersForRole,
  getPendingSyncTableIds,
  shouldShowLoadingScreen,
} from '../core/salePayload.mjs';
import {
  getSyncStatus, queueOperation, processSyncQueue, initSyncService, onSyncStatusChange, SyncStatus,
  hasPendingOrReviewForRecord, getSyncQueueItems, reassignOrderNumberAndRetry, dismissQueueItem, dismissQueuedTreasuryForOrder
} from '../services/syncService';
import {
  registerDeviceWithServer, getDeviceCode, getNextOrderNumberPreview, getOrderDisplayNumber, allocateOrderIdentity
} from '../services/deviceIdentity';

const DEFAULT_SETTINGS: AppSettings = {
  restaurantNameEn: "Terrèa",
  restaurantNameAr: "Terrèa",
  branchNameAr: "الفرع الرئيسي",
  taxId: "123-456-789",
  addressAr: "15 شارع الجمهورية، القاهرة",
  phone: "02-12345678",
  taxRate: 0,
  serviceRate: 0,
  currencyEn: "EGP",
  currencyAr: "ج.م",
  printerName: "Default",
  printFormat: "thermal",
  autoBackup: true,
  defaultAutoPrint: true,
  defaultCompactView: false,
  adminUsername: "elmashad"
};

export type SaleResult = { order: Order; syncState: 'saved' | 'queued' };

interface DataContextType {
  categories: Category[];
  addCategory: (c: Category) => void;
  updateCategory: (c: Category) => void;
  deleteCategory: (id: string) => void;

  menuItems: MenuItem[];
  setMenuItems: React.Dispatch<React.SetStateAction<MenuItem[]>>;
  addMenuItem: (item: MenuItem) => void;
  updateMenuItem: (item: MenuItem) => void;
  deleteMenuItem: (id: string) => void;

  orders: Order[];
  setOrders: React.Dispatch<React.SetStateAction<Order[]>>;
  createSale: (payload: SaleRequestPayload, optimisticOrder?: Order) => Promise<SaleResult>;
  addOrder: (order: Order) => Promise<SaleResult>;
  voidSale: (id: string, reason: string, restock?: boolean) => Promise<void>;
  changeSalePaymentMethod: (id: string, paymentMethod: 'cash' | 'instapay' | 'credit', customerId?: string) => Promise<void>;
  lastCompletedOrderId: string | null;
  deviceCode: string | null;
  nextOrderPreview: string | null;

  customerOrders: CustomerOrder[];
  refreshCustomerOrders: () => Promise<void>;

  tables: Table[];
  addTable: (t: Table) => void;
  updateTable: (t: Table) => void;
  saveTableNow: (t: Table) => Promise<Table>;
  applyTableLocally: (t: Table) => void;
  /** Latest tables from the server (or the local copy when offline / still saving). */
  refreshTables: () => Promise<Table[]>;
  deleteTable: (id: string) => void;
  saveTablesLayout: (updates: Partial<Table>[]) => Promise<Table[]>;

  floors: Floor[];
  refreshFloors: () => Promise<Floor[]>;
  addFloor: (f: Partial<Floor> & { nameAr: string; nameEn?: string }) => Promise<Floor>;
  updateFloor: (f: Floor) => Promise<Floor>;
  deleteFloor: (id: string) => Promise<void>;

  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  addInventoryItem: (item: InventoryItem) => void;
  editInventoryItem: (item: InventoryItem) => void;
  deleteInventoryItem: (id: string) => void;
  transferStock: (itemId: string, from: string, to: string, qty: number, notes?: string) => Promise<void>;
  submitStockCount: (warehouseId: string, reason: string, items: Array<{ itemId: string; actualQuantity: number }>) => Promise<void>;

  warehouses: Warehouse[];
  addWarehouse: (w: Warehouse) => void;
  updateWarehouse: (w: Warehouse) => void;
  deleteWarehouse: (id: string) => void;

  stockMovements: StockMovement[];

  customers: Customer[];
  addCustomer: (c: Customer) => void;
  updateCustomer: (c: Customer) => void;
  deleteCustomer: (id: string) => void;
  collectCustomerBalance: (customerId: string, amount: number, paymentMethod: 'cash' | 'instapay', note?: string) => Promise<void>;
  getCustomerStatement: (customerId: string) => Promise<{ customer: Customer; entries: PartyLedgerEntry[] }>;

  suppliers: Supplier[];
  addSupplier: (s: Supplier) => void;
  updateSupplier: (s: Supplier) => void;
  deleteSupplier: (id: string) => void;
  paySupplierBalance: (supplierId: string, amount: number, paymentMethod: 'cash' | 'instapay', note?: string) => Promise<void>;
  getSupplierStatement: (supplierId: string) => Promise<{ supplier: Supplier; entries: PartyLedgerEntry[] }>;

  treasury: TreasuryTransaction[];
  addTransaction: (t: TreasuryTransaction) => Promise<void>;
  updateTransaction: (t: TreasuryTransaction) => void;
  deleteTransaction: (id: string) => void;
  getTreasurySummary: () => Promise<{ cashBalance: number; instapayBalance: number }>;

  purchases: Purchase[];
  addPurchase: (p: Purchase) => Promise<void>;
  voidPurchase: (id: string, reason: string) => Promise<void>;
  deletePurchase: (id: string) => void;

  employees: Employee[];
  setEmployees: React.Dispatch<React.SetStateAction<Employee[]>>;
  addEmployee: (e: Employee) => void;
  updateEmployee: (e: Employee) => void;
  deleteEmployee: (id: string) => void;

  attendance: AttendanceRecord[];
  setAttendance: React.Dispatch<React.SetStateAction<AttendanceRecord[]>>;
  checkIn: (employeeId: string) => void;
  checkOut: (employeeId: string) => void;
  addManualAttendance: (record: AttendanceRecord) => void;

  loans: Loan[];
  addLoan: (loan: Loan) => void;
  deleteLoan: (id: string) => void;

  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  updateSettings: (s: AppSettings) => void;

  notifications: Notification[];
  addNotification: (n: Omit<Notification, 'id' | 'createdAt' | 'isRead'>) => void;
  markAsRead: (id: string) => void;
  clearNotifications: () => void;

  activeShift: Shift | null;
  shiftHistory: Shift[];
  openShift: (userId: string, userName: string, startBalance: number) => Promise<Shift>;
  closeShift: (endBalance: number) => Promise<(Shift & { cashSales: number; instapaySales: number; creditSales: number; collections: number; expenses: number; voids: number }) | null>;
  recordCashExpense: (amount: number, note: string) => Promise<void>;

  gamingDevices: GamingDevice[];
  setGamingDevices: React.Dispatch<React.SetStateAction<GamingDevice[]>>;
  gamingSessions: GamingSession[];
  setGamingSessions: React.Dispatch<React.SetStateAction<GamingSession[]>>;

  syncStatus: SyncStatus;
  unsyncedOrdersMap: Record<string, 'pending' | 'needs_review'>;
  pendingSyncTableIds: Set<string>;
  retryOrderWithNewNumber: (queueItemId: string) => Promise<void>;
  dismissFailedOrder: (queueItemId: string, orderId: string) => Promise<void>;
  isLoading: boolean;
  loadError: string | null;
  isUsingOfflineData: boolean;
  refreshData: () => Promise<void>;

  restoreData: (data: unknown) => void;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

// ── Helper: write + queue ──────────────────────────────────────────────────────
async function writeAndSync<T extends { id: string }>(
  store: Parameters<typeof idbPut>[0],
  entity: string,
  operation: 'create' | 'update' | 'delete',
  item: T | { id: string }
): Promise<void> {
  if (operation === 'delete') {
    await idbDelete(store, (item as { id: string }).id);
  } else if (operation === 'update') {
    const all = await idbGetAll<T>(store);
    const existing = all.find(r => r.id === (item as { id: string }).id);
    await idbPut(store, (existing ? { ...existing, ...item } : item) as T);
  } else {
    await idbPut(store, item as T);
  }

  // D1-R1-3: Never bypass the queue if this record already has pending/needs_review operations
  const recordId = (item as { id?: string })?.id;
  if (recordId && (await hasPendingOrReviewForRecord(entity, recordId))) {
    await queueOperation(entity, operation, item);
    return;
  }

  if (isOnline()) {
    try {
      if (entity === 'categories') {
        if (operation === 'create') await api.categories.create(item as Category);
        else if (operation === 'update') await api.categories.update(item as Category);
        else await api.categories.remove((item as { id: string }).id);
      } else if (entity === 'menuItems') {
        if (operation === 'create') await api.menu.create(item as MenuItem);
        else if (operation === 'update') await api.menu.update(item as MenuItem);
        else await api.menu.remove((item as { id: string }).id);
      } else if (entity === 'warehouses') {
        if (operation === 'create') await api.warehouses.create(item as Warehouse);
        else if (operation === 'update') await api.warehouses.update(item as Warehouse);
        else await api.warehouses.remove((item as { id: string }).id);
      } else if (entity === 'inventory') {
        if (operation === 'create') await api.inventory.create(item as InventoryItem);
        else if (operation === 'update') await api.inventory.update(item as InventoryItem);
        else await api.inventory.remove((item as { id: string }).id);
      } else if (entity === 'customers') {
        if (operation === 'create') await api.customers.create(item as Customer);
        else if (operation === 'update') await api.customers.update(item as Customer);
        else await api.customers.remove((item as { id: string }).id);
      } else if (entity === 'suppliers') {
        if (operation === 'create') await api.suppliers.create(item as Supplier);
        else if (operation === 'update') await api.suppliers.update(item as Supplier);
        else await api.suppliers.remove((item as { id: string }).id);
      } else if (entity === 'purchases') {
        if (operation === 'create') await api.purchases.create(item as Purchase);
      } else if (entity === 'treasury') {
        if (operation === 'create') await api.treasury.create(item as TreasuryTransaction);
        else if (operation === 'update') await api.treasury.update(item as TreasuryTransaction);
        else await api.treasury.remove((item as { id: string }).id);
      } else if (entity === 'employees') {
        if (operation === 'create') await api.employees.create(item as Employee);
        else if (operation === 'update') await api.employees.update(item as Employee);
        else await api.employees.remove((item as { id: string }).id);
      } else if (entity === 'attendance') {
        if (operation === 'create') await api.attendance.create(item as AttendanceRecord);
        else if (operation === 'update') await api.attendance.update(item as AttendanceRecord);
        else await api.attendance.remove((item as { id: string }).id);
      } else if (entity === 'loans') {
        if (operation === 'create') await api.loans.create(item as Loan);
        else await api.loans.remove((item as { id: string }).id);
      } else if (entity === 'tables') {
        if (operation === 'create') await api.tables.create(item as Table);
        else if (operation === 'update') await api.tables.update(item as Table);
        else await api.tables.remove((item as { id: string }).id);
      } else if (entity === 'notifications') {
        if (operation === 'create') await api.notifications.create(item as Notification);
        else await api.notifications.update(item as Notification);
      } else if (entity === 'gamingDevices') {
        if (operation === 'create') await api.gaming.createDevice(item as GamingDevice);
        else if (operation === 'update') await api.gaming.updateDevice(item as GamingDevice);
        else await api.gaming.removeDevice((item as { id: string }).id);
      } else if (entity === 'gamingSessions') {
        if (operation === 'create') await api.gaming.createSession(item as GamingSession);
        else if (operation === 'update') await api.gaming.updateSession(item as GamingSession);
      } else if (entity === 'settings') {
        await api.settings.update(item as unknown as AppSettings);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cafe:auth-required'));
      }
      if (err instanceof ApiError && (err.status === 403 || err.status === 409 || err.status === 422)) {
        notify.error(err.message || 'تعذر تنفيذ العملية بسبب قيود الصلاحيات أو البيانات');
        return;
      }
      await queueOperation(entity, operation, item, { skipImmediateSync: err instanceof ApiError && err.status === 401 });
    }
  } else {
    await queueOperation(entity, operation, item);
  }
}

// ── Provider ───────────────────────────────────────────────────────────────────
type BootTuple = [
  Category[], MenuItem[], Order[], Warehouse[], InventoryItem[], StockMovement[], Customer[], Supplier[],
  Purchase[], TreasuryTransaction[], Employee[], AttendanceRecord[], Loan[], Shift[], Table[], Floor[],
  Notification[], GamingDevice[], GamingSession[], AppSettings, CustomerOrder[]
];

async function loadBootDataBatched(isCashier: boolean): Promise<BootTuple> {
  const staff = (p: string) => (isCashier ? null : p);
  const paths = [
    '/categories', '/menu', '/orders', staff('/warehouses'), '/inventory', staff('/stock-movements'),
    '/customers', staff('/suppliers'), staff('/purchases'), staff('/treasury'), staff('/employees'),
    staff('/attendance'), staff('/loans'), '/shifts', '/tables', '/tables/floors', '/notifications',
    '/gaming/devices', '/gaming/sessions', '/settings', '/customer-orders',
  ];
  const results = await api.batch(paths.filter((p): p is string => p !== null));
  const take = (p: string | null, optional = false): unknown => {
    if (p === null) return [];
    const r = results[p];
    if (r && r.status >= 200 && r.status < 300) return r.body;
    if (optional) return [];
    throw new Error(`batch ${p} failed (${r?.status ?? 'no result'})`);
  };
  return [
    take(paths[0]), take(paths[1]), take(paths[2]), take(paths[3]), take(paths[4]), take(paths[5]),
    take(paths[6]), take(paths[7]), take(paths[8]), take(paths[9]), take(paths[10]), take(paths[11]),
    take(paths[12]), take(paths[13]), take(paths[14]), take(paths[15], true), take(paths[16]),
    take(paths[17]), take(paths[18]), take(paths[19]), take(paths[20]),
  ] as BootTuple;
}

export const DataProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { userRole, userId } = useAuth();
  const isCashier = userRole === 'cashier';
  const hasLoadedOnceRef = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isUsingOfflineData, setIsUsingOfflineData] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    online: navigator.onLine, syncing: false, pendingCount: 0, needsReviewCount: 0, lastSyncAt: null, error: null
  });
  const [unsyncedOrdersMap, setUnsyncedOrdersMap] = useState<Record<string, 'pending' | 'needs_review'>>({});
  const [pendingSyncTableIds, setPendingSyncTableIds] = useState<Set<string>>(() => new Set());

  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [floors, setFloors] = useState<Floor[]>([]);
  const tablesRef = useRef(tables);
  tablesRef.current = tables;
  const tableWrites = useRef(0);
  const tableQueue = useRef<Promise<void>>(Promise.resolve());
  const [deviceCode, setDeviceCode] = useState<string | null>(() => getDeviceCode());
  const [nextOrderPreview, setNextOrderPreview] = useState<string | null>(() => getNextOrderNumberPreview());
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [treasury, setTreasury] = useState<TreasuryTransaction[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [shiftHistory, setShiftHistory] = useState<Shift[]>([]);
  const [gamingDevices, setGamingDevices] = useState<GamingDevice[]>([]);
  const [gamingSessions, setGamingSessions] = useState<GamingSession[]>([]);
  const [lastCompletedOrderId, setLastCompletedOrderId] = useState<string | null>(null);
  const [customerOrders, setCustomerOrders] = useState<CustomerOrder[]>([]);

  const refreshCustomerOrders = useCallback(async () => {
    if (isOnline()) {
      try {
        const data = await api.customerOrders.list();
        setCustomerOrders(data);
      } catch (err) {
        console.error('Failed to fetch customer orders:', err);
      }
    }
  }, []);

  // ── Init sync service ──────────────────────────────────────────────────────
  useEffect(() => {
    initSyncService();
    const unsub = onSyncStatusChange(status => {
      setSyncStatus(status);
      void getSyncQueueItems().then(items => {
        const nextMap: Record<string, 'pending' | 'needs_review'> = {};
        for (const it of items) {
          if ((it.entity === 'orders' || it.entity === 'sales') && it.data && typeof it.data === 'object') {
            const oid = (it.data as { id?: string }).id;
            if (oid) {
              nextMap[oid] = it.status === 'needs_review' ? 'needs_review' : 'pending';
            }
          }
        }
        setUnsyncedOrdersMap(nextMap);
        setPendingSyncTableIds(getPendingSyncTableIds(items));
      });
    });
    return unsub;
  }, []);

  // ── Keep employees + settings in localStorage for AuthContext ─────────────
  useEffect(() => {
    if (employees.length > 0) localStorage.setItem('employees', JSON.stringify(employees));
  }, [employees]);
  useEffect(() => {
    localStorage.setItem('settings', JSON.stringify(settings));
  }, [settings]);

  // ── Load data on mount ─────────────────────────────────────────────────────
  const refreshData = useCallback(async () => {
      if (!hasLoadedOnceRef.current) setIsLoading(true);
      setLoadError(null);
      try {
        if (isOnline()) {
          // Load from API (source of truth)
          // One request for everything (was ~21 parallel requests, each with its own auth + cold start).
          // Falls back to the individual endpoints if the batch endpoint is unavailable.
          const batched = await loadBootDataBatched(isCashier).catch(() => null);
          const [
            cats, menu, ords, whs, inv, smov, custs, sups, purs, treas,
            emps, att, lns, shfts, tbls, flrs, notifs, gDevices, gSessions,
            settingsData, custOrders
          ] = batched ?? await Promise.all([
            api.categories.list(),
            api.menu.list(),
            api.orders.list().catch(() => [] as Order[]),
            isCashier ? Promise.resolve([]) : api.warehouses.list().catch(() => [] as Warehouse[]),
            api.inventory.list().catch(() => [] as InventoryItem[]),
            isCashier ? Promise.resolve([]) : api.stockMovements.list().catch(() => [] as StockMovement[]),
            api.customers.list().catch(() => [] as Customer[]),
            isCashier ? Promise.resolve([]) : api.suppliers.list().catch(() => [] as Supplier[]),
            isCashier ? Promise.resolve([]) : api.purchases.list().catch(() => [] as Purchase[]),
            isCashier ? Promise.resolve([]) : api.treasury.list().catch(() => [] as TreasuryTransaction[]),
            isCashier ? Promise.resolve([]) : api.employees.list().catch(() => [] as Employee[]),
            isCashier ? Promise.resolve([]) : api.attendance.list().catch(() => [] as AttendanceRecord[]),
            isCashier ? Promise.resolve([]) : api.loans.list().catch(() => [] as Loan[]),
            api.shifts.list().catch(() => [] as Shift[]),
            api.tables.list().catch(() => [] as Table[]),
            api.floors.list().catch(() => [] as Floor[]),
            api.notifications.list().catch(() => [] as Notification[]),
            api.gaming.listDevices().catch(() => [] as GamingDevice[]),
            api.gaming.listSessions().catch(() => [] as GamingSession[]),
            api.settings.get(),
            api.customerOrders.list().catch(() => [] as CustomerOrder[]),
          ]);

          const [queuedItems, localIdbOrders] = await Promise.all([
            getSyncQueueItems(),
            idbGetAll<Order>('orders').catch(() => [] as Order[]),
          ]);
          const mergedOrders = mergeServerAndQueuedOrders(ords, queuedItems, localIdbOrders, menu);
          setPendingSyncTableIds(getPendingSyncTableIds(queuedItems));
          const queuedOrders = mergedOrders.filter(o => !ords.some(so => so.id === o.id));

          const openShiftData = shfts.find(s => s.status === 'open' && (!userId || s.userId === userId)) || null;
          const closedShifts = shfts.filter(s => s.status === 'closed');
          const scopedOrders = filterOrdersForRole(mergedOrders, userRole, openShiftData?.id || null);
          const scopedServerOrders = filterOrdersForRole(ords, userRole, openShiftData?.id || null);

          setCategories(cats);
          setMenuItems(menu);
          setOrders(scopedOrders);
          setWarehouses(whs);
          setInventory(inv);
          setStockMovements(smov);
          setCustomers(custs);
          setSuppliers(sups);
          setPurchases(purs);
          setTreasury(treas);
          setEmployees(emps);
          setAttendance(att);
          setLoans(lns);
          setTables(tbls);
          setFloors(flrs);
          setNotifications(notifs);
          setGamingDevices(gDevices);
          setGamingSessions(gSessions);
          setCustomerOrders(custOrders);
          if (settingsData && Object.keys(settingsData).length > 0) {
          setSettings({ ...DEFAULT_SETTINGS, ...settingsData });
          }
          setIsUsingOfflineData(false);

          try {
            const queuedNums = queuedOrders
              .map(o => o.orderNumber)
              .filter((n): n is string => Boolean(n));
            const dev = await registerDeviceWithServer('POS', queuedNums);
            setDeviceCode(dev.deviceCode);
            setNextOrderPreview(getNextOrderNumberPreview());
          } catch {
            setDeviceCode(getDeviceCode());
            setNextOrderPreview(getNextOrderNumberPreview());
          }

          setActiveShift(openShiftData);
          setShiftHistory(closedShifts);

          // Persist to IndexedDB for offline use
          await saveAllToOfflineDB({
            categories: cats as unknown[],
            menuItems: menu as unknown[],
            orders: scopedServerOrders as unknown[],
            warehouses: whs as unknown[],
            inventory: inv as unknown[],
            stockMovements: smov as unknown[],
            customers: custs as unknown[],
            suppliers: sups as unknown[],
            purchases: purs as unknown[],
            treasury: treas as unknown[],
            employees: emps as unknown[],
            attendance: att as unknown[],
            loans: lns as unknown[],
            shifts: shfts as unknown[],
            tables: tbls as unknown[],
            floors: flrs as unknown[],
            notifications: notifs as unknown[],
            gamingDevices: gDevices as unknown[],
            gamingSessions: gSessions as unknown[],
            settings: settingsData,
          });
        } else {
          throw new Error('offline');
        }
      } catch (error) {
        // Fallback to IndexedDB
        console.log('ℹ️ Loading from IndexedDB (offline mode)');
        const data = await getAllOfflineData();
        const queuedOffline = await getSyncQueueItems().catch(() => []);
        const offlineMergedOrders = mergeServerAndQueuedOrders(
          data.orders as Order[],
          queuedOffline,
          data.orders as Order[],
          data.menuItems as MenuItem[]
        );
        setIsUsingOfflineData(true);
        const rawErrMsg = error instanceof Error ? error.message : '';
        setLoadError(
          !isOnline() || rawErrMsg === 'offline'
            ? 'لا يوجد اتصال بالإنترنت — أنت تعمل على البيانات المحفوظة محليًا.'
            : (rawErrMsg || 'تعذر الاتصال بالسيرفر — يتم عرض البيانات المحفوظة مؤقتًا.')
        );
        setCategories(data.categories as Category[]);
        setMenuItems(data.menuItems as MenuItem[]);
        const shifts = data.shifts as Shift[];
        const openShiftOffline = shifts.find(s => s.status === 'open' && (!userId || s.userId === userId)) || null;
        setActiveShift(openShiftOffline);
        setShiftHistory(shifts.filter(s => s.status === 'closed'));
        setOrders(filterOrdersForRole(offlineMergedOrders, userRole, openShiftOffline?.id || null));
        setWarehouses(data.warehouses as Warehouse[]);
        setInventory(data.inventory as InventoryItem[]);
        setStockMovements(data.stockMovements as StockMovement[]);
        setCustomers(data.customers as Customer[]);
        setSuppliers(data.suppliers as Supplier[]);
        setPurchases(data.purchases as Purchase[]);
        setTreasury(data.treasury as TreasuryTransaction[]);
        setEmployees(data.employees as Employee[]);
        setAttendance(data.attendance as AttendanceRecord[]);
        setLoans(data.loans as Loan[]);
        setTables(data.tables as Table[]);
        setFloors((data.floors as Floor[]) || []);
        setNotifications(data.notifications as Notification[]);
        setGamingDevices(data.gamingDevices as GamingDevice[]);
        setGamingSessions(data.gamingSessions as GamingSession[]);
        setDeviceCode(getDeviceCode());
        setNextOrderPreview(getNextOrderNumberPreview());

        if (data.settings && Object.keys(data.settings as object).length > 0) {
          setSettings({ ...DEFAULT_SETTINGS, ...(data.settings as unknown as AppSettings) });
        }
      } finally {
        hasLoadedOnceRef.current = true;
        setIsLoading(false);
      }
  }, [isCashier, userId, userRole]);

  useEffect(() => {
    void refreshData();
    const onSyncFlushed = () => { void refreshData(); };
    window.addEventListener('cafe:sync-flushed', onSyncFlushed);
    return () => window.removeEventListener('cafe:sync-flushed', onSyncFlushed);
  }, [refreshData]);

  // ── Categories ─────────────────────────────────────────────────────────────
  const addCategory = useCallback((c: Category) => {
    setCategories(prev => [...prev, c]);
    void writeAndSync('categories', 'categories', 'create', c);
  }, []);
  const updateCategory = useCallback((c: Category) => {
    setCategories(prev => prev.map(x => x.id === c.id ? c : x));
    void writeAndSync('categories', 'categories', 'update', c);
  }, []);
  const deleteCategory = useCallback((id: string) => {
    setCategories(prev => prev.filter(x => x.id !== id));
    void writeAndSync('categories', 'categories', 'delete', { id });
  }, []);

  // ── Menu ───────────────────────────────────────────────────────────────────
  const addMenuItem = useCallback((item: MenuItem) => {
    setMenuItems(prev => [...prev, item]);
    void writeAndSync('menuItems', 'menuItems', 'create', item);
  }, []);
  const updateMenuItem = useCallback((item: MenuItem) => {
    setMenuItems(prev => prev.map(x => x.id === item.id ? item : x));
    void writeAndSync('menuItems', 'menuItems', 'update', item);
  }, []);
  const deleteMenuItem = useCallback((id: string) => {
    setMenuItems(prev => prev.filter(x => x.id !== id));
    void writeAndSync('menuItems', 'menuItems', 'delete', { id });
  }, []);

  // ── Orders / Sales ────────────────────────────────────────────────────────
  const createSale = useCallback(async (payload: SaleRequestPayload, optimisticOrder?: Order): Promise<SaleResult> => {
    const fallbackOrder: Order = optimisticOrder || {
      id: payload.id,
      orderNumber: payload.orderNumber,
      items: [],
      subtotal: 0,
      discount: payload.discount || 0,
      tax: 0,
      serviceCharge: 0,
      total: 0,
      paymentMethod: payload.payment.method,
      amountReceived: payload.payment.received,
      customerId: payload.customerId,
      type: payload.orderType === 'dine_in' ? 'dine-in' : 'takeaway',
      source: payload.source,
      status: 'completed',
      tableId: payload.table?.id,
      tableName: payload.table?.name,
      createdAt: payload.createdAt || new Date().toISOString(),
      completedAt: new Date().toISOString(),
      shiftId: payload.shiftId,
    };

    await idbPut('orders', fallbackOrder);
    setOrders(prev => [fallbackOrder, ...prev.filter(o => o.id !== fallbackOrder.id)]);
    setDeviceCode(getDeviceCode());
    setNextOrderPreview(getNextOrderNumberPreview());

    if (isOnline()) {
      try {
        const serverOrder = await api.sales.create(payload);
        await idbPut('orders', serverOrder);
        setOrders(prev => [serverOrder, ...prev.filter(o => o.id !== serverOrder.id)]);
        await refreshData();
        return { order: serverOrder, syncState: 'saved' };
      } catch (err) {
        if (err instanceof ApiError && (err.status === 409 || err.status === 422 || err.status === 403)) {
          await idbDelete('orders', payload.id);
          setOrders(prev => prev.filter(o => o.id !== payload.id));
          throw err;
        }
        if (err instanceof ApiError && err.status === 401 && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cafe:auth-required'));
        }
        await queueOperation('sales', 'create', payload, {
          skipImmediateSync: err instanceof ApiError && err.status === 401,
        });
        return { order: fallbackOrder, syncState: 'queued' };
      }
    } else {
      await queueOperation('sales', 'create', payload, { skipImmediateSync: true });
      return { order: fallbackOrder, syncState: 'queued' };
    }
  }, [refreshData]);

  const addOrder = useCallback(async (order: Order): Promise<SaleResult> => {
    const shiftIdToUse = order.shiftId || activeShift?.id || '';
    const payload: SaleRequestPayload = buildSalePayloadFromOrder(order, shiftIdToUse);
    return createSale(payload, { ...order, status: 'completed', shiftId: shiftIdToUse });
  }, [activeShift, createSale]);

  const voidSale = useCallback(async (id: string, reason: string, restock = false) => {
    await api.sales.void(id, { reason, restock, shiftId: activeShift?.id });
    await refreshData();
  }, [activeShift, refreshData]);

  const changeSalePaymentMethod = useCallback(async (
    id: string,
    paymentMethod: 'cash' | 'instapay' | 'credit',
    customerId?: string
  ) => {
    await api.sales.changePaymentMethod(id, { paymentMethod, customerId });
    await refreshData();
  }, [refreshData]);

  const retryOrderWithNewNumber = useCallback(async (queueItemId: string) => {
    const identity = allocateOrderIdentity();
    const res = await reassignOrderNumberAndRetry(queueItemId, identity.id, identity.orderNumber);
    if (!res) return;
    setOrders(prev =>
      prev.map(o => (o.id === res.oldOrderId ? (res.newOrder as unknown as Order) : o))
    );
    setTreasury(prev =>
      prev.map(t =>
        t.referenceId === res.oldOrderId
          ? { ...t, referenceId: identity.id, description: `Order #${identity.orderNumber}` }
          : t
      )
    );
    setNextOrderPreview(getNextOrderNumberPreview());
  }, []);

  const dismissFailedOrder = useCallback(async (queueItemId: string, orderId: string) => {
    await dismissQueueItem(queueItemId);
    if (orderId) {
      await idbDelete('orders', orderId);
      await dismissQueuedTreasuryForOrder(orderId);
      setOrders(prev => prev.filter(o => o.id !== orderId));
      setTreasury(prev => prev.filter(t => t.referenceId !== orderId));
    }
  }, []);

  // ── Tables ────────────────────────────────────────────────────────────────
  const addTable = useCallback((t: Table) => {
    setTables(prev => [...prev, t]);
    void writeAndSync('tables', 'tables', 'create', t);
  }, []);
  const applyTableLocally = useCallback((t: Table) => {
    tablesRef.current = tablesRef.current.map(x => x.id === t.id ? t : x);
    setTables(tablesRef.current);
    void idbPut('tables', t);
  }, []);

  const updateTable = useCallback((t: Table) => {
    tablesRef.current = tablesRef.current.map(x => x.id === t.id ? t : x);
    setTables(tablesRef.current);
    // One at a time, so two quick changes to the same table reach the server in order.
    tableWrites.current += 1;
    tableQueue.current = tableQueue.current
      .then(() => writeAndSync('tables', 'tables', 'update', t))
      .catch(err => console.error('Failed to save table:', err))
      .finally(() => { tableWrites.current -= 1; });
  }, []);

  const saveTableNow = useCallback(async (t: Table): Promise<Table> => {
    await tableQueue.current;
    tablesRef.current = tablesRef.current.map(x => x.id === t.id ? t : x);
    setTables(tablesRef.current);
    tableWrites.current += 1;
    let savedTable = t;
    try {
      await idbPut('tables', t);
      if (isOnline()) {
        try {
          const fromServer = await api.tables.update(t);
          if (fromServer && fromServer.id) {
            savedTable = fromServer;
            tablesRef.current = tablesRef.current.map(x => x.id === savedTable.id ? savedTable : x);
            setTables(tablesRef.current);
            await idbPut('tables', savedTable);
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 401 && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('cafe:auth-required'));
          }
          await queueOperation('tables', 'update', t, { skipImmediateSync: err instanceof ApiError && err.status === 401 });
        }
      } else {
        await queueOperation('tables', 'update', t);
      }
    } finally {
      tableWrites.current -= 1;
    }
    return savedTable;
  }, []);
  const refreshTables = useCallback(async () => {
    const version = () => `${tableWrites.current}|${tablesRef.current.map(t => t.id + t.status + tabSignature(t))}`;
    await tableQueue.current;
    const before = version();
    if (!isOnline() || getSyncStatus().pendingCount > 0) return tablesRef.current;
    try {
      const fresh = await api.tables.list();
      if (before !== version()) return tablesRef.current; // changed here meanwhile: keep the newer copy
      tablesRef.current = fresh;
      setTables(fresh);
    } catch (err) {
      console.error('Failed to fetch tables:', err);
    }
    return tablesRef.current;
  }, []);
  const deleteTable = useCallback((id: string) => {
    setTables(prev => prev.filter(x => x.id !== id));
    void writeAndSync('tables', 'tables', 'delete', { id });
  }, []);

  const saveTablesLayout = useCallback(async (updates: Partial<Table>[]): Promise<Table[]> => {
    const byId = new Map(updates.map(u => [u.id, u]));
    const optimistic = tablesRef.current.map(t => {
      const patch = byId.get(t.id);
      return patch ? { ...t, ...patch } : t;
    });
    tablesRef.current = optimistic;
    setTables(optimistic);
    if (isOnline()) {
      const res = await api.tables.saveLayoutBatch(updates);
      if (res?.tables) {
        tablesRef.current = res.tables;
        setTables(res.tables);
        for (const t of res.tables) void idbPut('tables', t);
        return res.tables;
      }
    } else {
      for (const t of optimistic) {
        if (byId.has(t.id)) void writeAndSync('tables', 'tables', 'update', t);
      }
    }
    return tablesRef.current;
  }, []);

  const refreshFloors = useCallback(async (): Promise<Floor[]> => {
    if (!isOnline()) return floors;
    try {
      const fresh = await api.floors.list();
      setFloors(fresh);
      for (const f of fresh) void idbPut('floors', f);
      return fresh;
    } catch (err) {
      console.error('Failed to fetch floors:', err);
      return floors;
    }
  }, [floors]);

  const addFloor = useCallback(async (f: Partial<Floor> & { nameAr: string; nameEn?: string }): Promise<Floor> => {
    const created = await api.floors.create(f);
    setFloors(prev => [...prev.filter(x => x.id !== created.id), created].sort((a, b) => a.sortOrder - b.sortOrder));
    void idbPut('floors', created);
    return created;
  }, []);

  const updateFloor = useCallback(async (f: Floor): Promise<Floor> => {
    const saved = await api.floors.update(f);
    setFloors(prev => prev.map(x => x.id === saved.id ? saved : x).sort((a, b) => a.sortOrder - b.sortOrder));
    void idbPut('floors', saved);
    return saved;
  }, []);

  const deleteFloor = useCallback(async (id: string): Promise<void> => {
    await api.floors.remove(id);
    setFloors(prev => prev.filter(x => x.id !== id));
    void idbDelete('floors', id);
    await refreshTables();
  }, [refreshTables]);

  // ── Inventory ─────────────────────────────────────────────────────────────
  const addInventoryItem = useCallback((item: InventoryItem) => {
    setInventory(prev => [...prev, item]);
    void writeAndSync('inventory', 'inventory', 'create', item).then(() => {
      if (isOnline()) void refreshData();
    });
  }, [refreshData]);
  const editInventoryItem = useCallback((item: InventoryItem) => {
    setInventory(prev => prev.map(x => x.id === item.id ? item : x));
    void writeAndSync('inventory', 'inventory', 'update', item);
  }, []);
  const deleteInventoryItem = useCallback((id: string) => {
    setInventory(prev => prev.filter(x => x.id !== id));
    void writeAndSync('inventory', 'inventory', 'delete', { id });
  }, []);

  const transferStock = useCallback(async (itemId: string, fromWarehouseId: string, toWarehouseId: string, quantity: number, notes?: string) => {
    await api.stock.transfer({ itemId, fromWarehouseId, toWarehouseId, quantity, note: notes });
    await refreshData();
  }, [refreshData]);

  const submitStockCount = useCallback(async (warehouseId: string, reason: string, items: Array<{ itemId: string; actualQuantity: number }>) => {
    await api.stock.count({ warehouseId, reason, items });
    await refreshData();
  }, [refreshData]);

  // ── Warehouses ────────────────────────────────────────────────────────────
  const addWarehouse = useCallback((w: Warehouse) => {
    setWarehouses(prev => [...prev, w]);
    void writeAndSync('warehouses', 'warehouses', 'create', w);
  }, []);
  const updateWarehouse = useCallback((w: Warehouse) => {
    setWarehouses(prev => prev.map(x => x.id === w.id ? w : x));
    void writeAndSync('warehouses', 'warehouses', 'update', w);
  }, []);
  const deleteWarehouse = useCallback((id: string) => {
    setWarehouses(prev => prev.filter(x => x.id !== id));
    void writeAndSync('warehouses', 'warehouses', 'delete', { id });
  }, []);

  // ── Customers ─────────────────────────────────────────────────────────────
  const addCustomer = useCallback((c: Customer) => {
    setCustomers(prev => [...prev, c]);
    void writeAndSync('customers', 'customers', 'create', c);
  }, []);
  const updateCustomer = useCallback((c: Customer) => {
    setCustomers(prev => prev.map(x => x.id === c.id ? c : x));
    void writeAndSync('customers', 'customers', 'update', c);
  }, []);
  const deleteCustomer = useCallback((id: string) => {
    setCustomers(prev => prev.filter(x => x.id !== id));
    void writeAndSync('customers', 'customers', 'delete', { id });
  }, []);

  const collectCustomerBalance = useCallback(async (
    customerId: string,
    amount: number,
    paymentMethod: 'cash' | 'instapay',
    note?: string
  ) => {
    await api.customers.collect(customerId, { amount, paymentMethod, shiftId: activeShift?.id, note });
    await refreshData();
  }, [activeShift, refreshData]);

  const getCustomerStatement = useCallback((customerId: string) => api.customers.statement(customerId), []);

  // ── Suppliers ─────────────────────────────────────────────────────────────
  const addSupplier = useCallback((s: Supplier) => {
    setSuppliers(prev => [...prev, s]);
    void writeAndSync('suppliers', 'suppliers', 'create', s);
  }, []);
  const updateSupplier = useCallback((s: Supplier) => {
    setSuppliers(prev => prev.map(x => x.id === s.id ? s : x));
    void writeAndSync('suppliers', 'suppliers', 'update', s);
  }, []);
  const deleteSupplier = useCallback((id: string) => {
    setSuppliers(prev => prev.filter(x => x.id !== id));
    void writeAndSync('suppliers', 'suppliers', 'delete', { id });
  }, []);
  const paySupplierBalance = useCallback(async (
    supplierId: string,
    amount: number,
    paymentMethod: 'cash' | 'instapay',
    note?: string
  ) => {
    await api.suppliers.pay(supplierId, { amount, paymentMethod, shiftId: activeShift?.id, note });
    await refreshData();
  }, [activeShift, refreshData]);
  const getSupplierStatement = useCallback((supplierId: string) => api.suppliers.statement(supplierId), []);

  // ── Treasury ──────────────────────────────────────────────────────────────
  const addTransaction = useCallback((t: TreasuryTransaction) => {
    setTreasury(prev => [t, ...prev]);
    return writeAndSync('treasury', 'treasury', 'create', t).then(() => {
      if (isOnline()) return refreshData();
    });
  }, [refreshData]);
  const updateTransaction = useCallback((t: TreasuryTransaction) => {
    setTreasury(prev => prev.map(x => x.id === t.id ? t : x));
    void writeAndSync('treasury', 'treasury', 'update', t);
  }, []);
  const deleteTransaction = useCallback((id: string) => {
    setTreasury(prev => prev.filter(x => x.id !== id));
    void writeAndSync('treasury', 'treasury', 'delete', { id });
  }, []);
  const getTreasurySummary = useCallback(() => api.treasury.summary(), []);

  // ── Purchases ─────────────────────────────────────────────────────────────
  const addPurchase = useCallback(async (purchase: Purchase) => {
    await api.purchases.create(purchase);
    await refreshData();
  }, [refreshData]);

  const voidPurchase = useCallback(async (id: string, reason: string) => {
    await api.purchases.void(id, reason);
    await refreshData();
  }, [refreshData]);

  const deletePurchase = useCallback((id: string) => {
    void voidPurchase(id, 'إلغاء فاتورة شراء');
  }, [voidPurchase]);

  // ── Employees ─────────────────────────────────────────────────────────────
  const addEmployee = useCallback((e: Employee) => {
    setEmployees(prev => [...prev, e]);
    void writeAndSync('employees', 'employees', 'create', e);
  }, []);
  const updateEmployee = useCallback((e: Employee) => {
    setEmployees(prev => prev.map(x => x.id === e.id ? e : x));
    void writeAndSync('employees', 'employees', 'update', e);
  }, []);
  const deleteEmployee = useCallback((id: string) => {
    setEmployees(prev => prev.filter(x => x.id !== id));
    void writeAndSync('employees', 'employees', 'delete', { id });
  }, []);

  // ── Attendance ────────────────────────────────────────────────────────────
  const checkIn = useCallback((employeeId: string) => {
    const today = new Date().toISOString().split('T')[0];
    const rec: AttendanceRecord = {
      id: Date.now().toString(),
      employeeId,
      date: today,
      checkIn: new Date().toISOString(),
      hoursWorked: 0,
      status: 'present'
    };
    setAttendance(prev => [rec, ...prev]);
    void writeAndSync('attendance', 'attendance', 'create', rec);
  }, []);

  const checkOut = useCallback((employeeId: string) => {
    setAttendance(prev => prev.map(record => {
      const today = new Date().toISOString().split('T')[0];
      if (record.employeeId === employeeId && record.date === today && !record.checkOut) {
        const checkOutTime = new Date();
        const checkInTime = new Date(record.checkIn);
        const hours = (checkOutTime.getTime() - checkInTime.getTime()) / (1000 * 60 * 60);
        const updated = { ...record, checkOut: checkOutTime.toISOString(), hoursWorked: parseFloat(hours.toFixed(2)) };
        void writeAndSync('attendance', 'attendance', 'update', updated);
        return updated;
      }
      return record;
    }));
  }, []);

  const addManualAttendance = useCallback((record: AttendanceRecord) => {
    setAttendance(prev => [record, ...prev]);
    void writeAndSync('attendance', 'attendance', 'create', record);
  }, []);

  // ── Loans ─────────────────────────────────────────────────────────────────
  const addLoan = useCallback((loan: Loan) => {
    setLoans(prev => [loan, ...prev]);
    void writeAndSync('loans', 'loans', 'create', loan);
  }, []);
  const deleteLoan = useCallback((id: string) => {
    setLoans(prev => prev.filter(x => x.id !== id));
    void writeAndSync('loans', 'loans', 'delete', { id });
  }, []);

  // ── Settings ──────────────────────────────────────────────────────────────
  const updateSettings = useCallback((newSettings: AppSettings) => {
    setSettings(newSettings);
    void idbPut('settings', { ...(newSettings as object), id: 'main' } as { id: string });
    if (isOnline()) {
      void api.settings.update(newSettings).catch(() => {
        void queueOperation('settings', 'update', newSettings);
      });
    } else {
      void queueOperation('settings', 'update', newSettings);
    }
  }, []);

  // ── Notifications ─────────────────────────────────────────────────────────
  const addNotification = useCallback((n: Omit<Notification, 'id' | 'createdAt' | 'isRead'>) => {
    const newNotif: Notification = { ...n, id: Date.now().toString(), createdAt: new Date().toISOString(), isRead: false };
    setNotifications(prev => [newNotif, ...prev].slice(0, 50));
    void writeAndSync('notifications', 'notifications', 'create', newNotif);
  }, []);

  const markAsRead = useCallback((id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    void writeAndSync('notifications', 'notifications', 'update', { id, isRead: true });
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    void idbClear('notifications');
    if (isOnline()) void api.notifications.clear().catch(() => {});
  }, []);

  // ── Shifts ────────────────────────────────────────────────────────────────
  const openShift = useCallback(async (_userId: string, userName: string, startBalance: number) => {
    const newShift = await api.shifts.open({ startBalance });
    setActiveShift(newShift);
    await idbPut('shifts', newShift);
    addNotification({ titleAr: 'تم فتح الوردية', titleEn: 'Shift Opened', messageAr: `تم بدء وردية جديدة للمستخدم: ${userName}`, messageEn: `New shift started by: ${userName}`, type: 'info' });
    return newShift;
  }, [addNotification]);

  const closeShift = useCallback(async (endBalance: number) => {
    if (!activeShift) return null;
    const summary = await api.shifts.close(activeShift.id, { actualBalance: endBalance });
    const closedShift = { ...activeShift, ...summary, status: 'closed' as const };
    setShiftHistory(prev => [closedShift, ...prev]);
    setActiveShift(null);
    await idbPut('shifts', closedShift);
    addNotification({ titleAr: 'تم إغلاق الوردية', titleEn: 'Shift Closed', messageAr: `تم إغلاق وردية المستخدم: ${activeShift.userName}`, messageEn: `Shift closed for: ${activeShift.userName}`, type: 'success' });
    await refreshData();
    return summary;
  }, [activeShift, addNotification, refreshData]);

  const recordCashExpense = useCallback(async (amount: number, note: string) => {
    if (!activeShift) throw new Error('يجب فتح وردية أولاً');
    await api.cash.expense({ shiftId: activeShift.id, amount, note });
    await refreshData();
  }, [activeShift, refreshData]);

  // ── Restore ───────────────────────────────────────────────────────────────
  const restoreData = useCallback((data: unknown) => {
    const d = data as Record<string, unknown>;
    if (d.categories) setCategories(d.categories as Category[]);
    if (d.menuItems) setMenuItems(d.menuItems as MenuItem[]);
    if (d.orders) setOrders(d.orders as Order[]);
    if (d.inventory) setInventory(d.inventory as InventoryItem[]);
    if (d.warehouses) setWarehouses(d.warehouses as Warehouse[]);
    if (d.stockMovements) setStockMovements(d.stockMovements as StockMovement[]);
    if (d.customers) setCustomers(d.customers as Customer[]);
    if (d.suppliers) setSuppliers(d.suppliers as Supplier[]);
    if (d.treasury) setTreasury(d.treasury as TreasuryTransaction[]);
    if (d.employees) setEmployees(d.employees as Employee[]);
    if (d.attendance) setAttendance(d.attendance as AttendanceRecord[]);
    if (d.loans) setLoans(d.loans as Loan[]);
    if (d.purchases) setPurchases(d.purchases as Purchase[]);
    if (d.settings) setSettings(d.settings as AppSettings);
    if (d.notifications) setNotifications(d.notifications as Notification[]);
  }, []);

  return (
    <DataContext.Provider value={{
      categories, addCategory, updateCategory, deleteCategory,
      menuItems, setMenuItems, addMenuItem, updateMenuItem, deleteMenuItem,
      orders, setOrders, createSale, addOrder, voidSale, changeSalePaymentMethod,
      lastCompletedOrderId, deviceCode, nextOrderPreview,
      customerOrders, refreshCustomerOrders,
      tables, addTable, updateTable, saveTableNow, applyTableLocally, deleteTable, refreshTables, saveTablesLayout,
      floors, refreshFloors, addFloor, updateFloor, deleteFloor,
      inventory, setInventory, addInventoryItem, editInventoryItem, deleteInventoryItem, transferStock, submitStockCount,
      warehouses, addWarehouse, updateWarehouse, deleteWarehouse,
      stockMovements,
      customers, addCustomer, updateCustomer, deleteCustomer, collectCustomerBalance, getCustomerStatement,
      suppliers, addSupplier, updateSupplier, deleteSupplier, paySupplierBalance, getSupplierStatement,
      treasury, addTransaction, updateTransaction, deleteTransaction, getTreasurySummary,
      purchases, addPurchase, voidPurchase, deletePurchase,
      employees, setEmployees, addEmployee, updateEmployee, deleteEmployee,
      attendance, setAttendance, checkIn, checkOut, addManualAttendance,
      loans, addLoan, deleteLoan,
      settings, setSettings, updateSettings,
      notifications, addNotification, markAsRead, clearNotifications,
      activeShift, shiftHistory, openShift, closeShift, recordCashExpense,
      gamingDevices, setGamingDevices, gamingSessions, setGamingSessions,
      syncStatus, unsyncedOrdersMap, pendingSyncTableIds, retryOrderWithNewNumber, dismissFailedOrder,
      isLoading, loadError, isUsingOfflineData, refreshData,
      restoreData,
    }}>
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used within DataProvider');
  return ctx;
};
