import { api, SyncQueueItem, isOnline, SaleRequestPayload } from './api';
import {
  idbGetAllSyncQueue, idbAddToSyncQueue, idbRemoveFromSyncQueue,
  idbGetMeta, idbSetMeta, idbBulkPut, saveAllToOfflineDB, idbPut, idbDelete
} from './offlineDB';
import {
  applyMutationToQueue,
  createSyncDrainRunner,
  getRecordKey,
  hasQueuedRecord,
  processQueueItems,
  reassignQueuedOrderId,
} from './syncQueueLogic.mjs';

const inFlightRecordKeys = new Set<string>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let consecutiveTransientFailures = 0;
let syncListeners: Array<(status: SyncStatus) => void> = [];

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  pendingCount: number;
  needsReviewCount: number;
  lastSyncAt: string | null;
  error: string | null;
}

let currentStatus: SyncStatus = {
  online: navigator.onLine,
  syncing: false,
  pendingCount: 0,
  needsReviewCount: 0,
  lastSyncAt: null,
  error: null,
};

function notifyListeners() {
  for (const listener of syncListeners) {
    listener({ ...currentStatus });
  }
}

function updateCountsFromQueue(queue: SyncQueueItem[]) {
  currentStatus.pendingCount = queue.filter(i => i.status !== 'needs_review').length;
  currentStatus.needsReviewCount = queue.filter(i => i.status === 'needs_review').length;
}

function scheduleRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (!isOnline() || currentStatus.pendingCount === 0) return;
  const delayMs = Math.min(60000, 2000 * Math.pow(2, Math.min(consecutiveTransientFailures, 5)));
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (isOnline()) void processSyncQueue();
  }, delayMs);
}

export const getSyncStatus = (): SyncStatus => currentStatus;

export async function getSyncQueueItems(): Promise<SyncQueueItem[]> {
  const queue = await idbGetAllSyncQueue();
  return [...queue].sort((a, b) => a.timestamp - b.timestamp);
}

export async function retryQueueItem(id: string): Promise<void> {
  const queue = await idbGetAllSyncQueue();
  const item = queue.find(q => q.id === id);
  if (!item) return;
  await idbAddToSyncQueue({
    ...item,
    status: 'pending',
    lastError: undefined,
    lastStatus: undefined,
    lastCode: undefined,
  });
  const updated = await idbGetAllSyncQueue();
  updateCountsFromQueue(updated);
  notifyListeners();
  if (isOnline()) {
    await processSyncQueue();
  }
}

export async function reassignOrderNumberAndRetry(
  queueItemId: string,
  newId: string,
  newOrderNumber: string
): Promise<{ oldOrderId: string; newOrder: Record<string, unknown> } | null> {
  const queue = await idbGetAllSyncQueue();
  const res = await reassignQueuedOrderId(queue, queueItemId, newId, newOrderNumber, {
    save: item => idbAddToSyncQueue(item),
  });
  if (!res) return null;

  await idbDelete('orders', res.oldOrderId);
  await idbPut('orders', res.newOrder as { id: string });

  const updatedQueue = await idbGetAllSyncQueue();
  updateCountsFromQueue(updatedQueue);
  notifyListeners();
  if (isOnline()) {
    await processSyncQueue();
  }
  return res;
}

export async function dismissQueuedTreasuryForOrder(orderId: string): Promise<void> {
  const queue = await idbGetAllSyncQueue();
  for (const q of queue) {
    if (
      q.entity === 'treasury' &&
      q.operation === 'create' &&
      q.data &&
      typeof q.data === 'object' &&
      (q.data as { referenceId?: string }).referenceId === orderId
    ) {
      await idbRemoveFromSyncQueue(q.id);
    }
  }
  const updated = await idbGetAllSyncQueue();
  updateCountsFromQueue(updated);
  notifyListeners();
}

export async function hasPendingOrReviewForRecord(entity: string, id: string): Promise<boolean> {
  const queue = await idbGetAllSyncQueue();
  return hasQueuedRecord(queue, `${entity}:${id}`);
}

export async function dismissQueueItem(id: string): Promise<void> {
  await idbRemoveFromSyncQueue(id);
  const updated = await idbGetAllSyncQueue();
  updateCountsFromQueue(updated);
  notifyListeners();
}

export function onSyncStatusChange(fn: (status: SyncStatus) => void) {
  syncListeners.push(fn);
  fn({ ...currentStatus });
  return () => {
    syncListeners = syncListeners.filter(l => l !== fn);
  };
}

export async function queueOperation(
  entity: string,
  operation: 'create' | 'update' | 'delete',
  data: unknown,
  options?: { skipImmediateSync?: boolean }
): Promise<void> {
  const existing = await idbGetAllSyncQueue();
  await applyMutationToQueue(
    existing,
    { entity, operation, data },
    {
      save: item => idbAddToSyncQueue(item),
      remove: id => idbRemoveFromSyncQueue(id),
    },
    inFlightRecordKeys
  );
  const queue = await idbGetAllSyncQueue();
  currentStatus.online = isOnline();
  updateCountsFromQueue(queue);
  notifyListeners();

  if (isOnline() && !options?.skipImmediateSync) {
    void processSyncQueue();
  }
}

export async function migrateLegacySyncQueue(): Promise<void> {
  const queue = await idbGetAllSyncQueue();
  const legacyOrderCreates = queue.filter(q => q.entity === 'orders' && q.operation === 'create');
  if (legacyOrderCreates.length === 0) return;

  const migratedIds = new Set<string>();
  for (const item of legacyOrderCreates) {
    const o = (item.data || {}) as Record<string, any>;
    if (!o.id) continue;
    migratedIds.add(String(o.id));
    const lines = Array.isArray(o.items)
      ? o.items.map((it: any) => ({
          menuItemId: it.menuItemId || it.id,
          variantId: it.selectedVariant?.id,
          addonIds: Array.isArray(it.selectedAddons) ? it.selectedAddons.map((a: any) => a.id) : [],
          quantity: Number(it.quantity || 1),
          note: it.notes || '',
          unitPriceShown: it.unitPrice ?? it.basePrice,
        }))
      : [];
    const salePayload: SaleRequestPayload = {
      id: String(o.id),
      orderNumber: String(o.orderNumber || o.id),
      createdAt: o.createdAt || new Date().toISOString(),
      source: 'pos',
      lines,
      payment: {
        method: o.paymentMethod === 'card' ? 'instapay' : (o.paymentMethod || 'cash'),
        received: o.amountReceived,
      },
      customerId: o.customerId,
      orderType: o.type === 'dine-in' ? 'dine_in' : (o.type === 'customer' ? 'takeaway' : (o.type || 'takeaway')),
      discount: Number(o.discount || 0),
      shiftId: String(o.shiftId || ''),
    };
    await idbAddToSyncQueue({
      ...item,
      entity: 'sales',
      recordKey: `sales:${o.id}`,
      data: salePayload,
    });
  }

  for (const q of queue) {
    const d = (q.data || {}) as Record<string, any>;
    const isLinkedTreasury = q.entity === 'treasury' && d.referenceId && migratedIds.has(String(d.referenceId));
    const isLinkedShift = q.entity === 'shifts' && migratedIds.size > 0;
    const isLegacyOrderUpdate = q.entity === 'orders' && q.operation !== 'create' && d.id && migratedIds.has(String(d.id));
    if (isLinkedTreasury || isLinkedShift || isLegacyOrderUpdate) {
      await idbRemoveFromSyncQueue(q.id);
    }
  }
}

const syncDrainRunner = createSyncDrainRunner({
  isOnline,
  runPass: async () => {
    currentStatus.syncing = true;
    currentStatus.error = null;
    notifyListeners();

    try {
      await migrateLegacySyncQueue();
      const queue = await idbGetAllSyncQueue();
      if (queue.length === 0) {
        currentStatus.pendingCount = 0;
        currentStatus.needsReviewCount = 0;
        consecutiveTransientFailures = 0;
        return { processed: 0, transientFailures: 0, pendingCount: 0, needsReviewCount: 0 };
      }

      const result = await processQueueItems(
        queue,
        async item => {
          const key = getRecordKey(item);
          inFlightRecordKeys.add(key);
          try {
            await executeQueueItem(item);
          } finally {
            inFlightRecordKeys.delete(key);
          }
        },
        {
          all: () => idbGetAllSyncQueue(),
          save: item => idbAddToSyncQueue(item),
          remove: id => idbRemoveFromSyncQueue(id),
        }
      );

      currentStatus.pendingCount = result.pendingCount;
      currentStatus.needsReviewCount = result.needsReviewCount;
      if (result.stoppedOnAuth) {
        currentStatus.error = 'يجب تسجيل الدخول لاستكمال المزامنة';
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cafe:auth-required'));
        }
      } else {
        currentStatus.lastSyncAt = new Date().toISOString();
        await idbSetMeta('lastSyncAt', currentStatus.lastSyncAt);
      }

      if (result.processed > 0) {
        consecutiveTransientFailures = 0;
      }
      return result;
    } catch (err) {
      currentStatus.error = (err as Error).message;
      return {
        processed: 0,
        transientFailures: 1,
        pendingCount: currentStatus.pendingCount,
        needsReviewCount: currentStatus.needsReviewCount,
      };
    } finally {
      currentStatus.syncing = false;
      notifyListeners();
    }
  },
  onTransientFailure: result => {
    if (result.pendingCount > 0) {
      consecutiveTransientFailures += 1;
      scheduleRetry();
    }
  },
});

export async function processSyncQueue(): Promise<void> {
  await syncDrainRunner.trigger();
}

async function executeQueueItem(item: SyncQueueItem): Promise<void> {
  const { entity, operation, data } = item;

  const entityMap: Record<string, Record<string, (d: unknown) => Promise<unknown>>> = {
    categories: {
      create: (d) => api.categories.create(d as Parameters<typeof api.categories.create>[0]),
      update: (d) => api.categories.update(d as Parameters<typeof api.categories.update>[0]),
      delete: (d) => api.categories.remove((d as { id: string }).id),
    },
    menuItems: {
      create: (d) => api.menu.create(d as Parameters<typeof api.menu.create>[0]),
      update: (d) => api.menu.update(d as Parameters<typeof api.menu.update>[0]),
      delete: (d) => api.menu.remove((d as { id: string }).id),
    },
    orders: {},
    sales: {
      create: (d) => api.sales.create(d as SaleRequestPayload),
    },
    warehouses: {
      create: (d) => api.warehouses.create(d as Parameters<typeof api.warehouses.create>[0]),
      update: (d) => api.warehouses.update(d as Parameters<typeof api.warehouses.update>[0]),
      delete: (d) => api.warehouses.remove((d as { id: string }).id),
    },
    inventory: {
      create: (d) => api.inventory.create(d as Parameters<typeof api.inventory.create>[0]),
      update: (d) => api.inventory.update(d as Parameters<typeof api.inventory.update>[0]),
      delete: (d) => api.inventory.remove((d as { id: string }).id),
    },
    stockMovements: {},
    customers: {
      create: (d) => api.customers.create(d as Parameters<typeof api.customers.create>[0]),
      update: (d) => api.customers.update(d as Parameters<typeof api.customers.update>[0]),
      delete: (d) => api.customers.remove((d as { id: string }).id),
    },
    suppliers: {
      create: (d) => api.suppliers.create(d as Parameters<typeof api.suppliers.create>[0]),
      update: (d) => api.suppliers.update(d as Parameters<typeof api.suppliers.update>[0]),
      delete: (d) => api.suppliers.remove((d as { id: string }).id),
    },
    purchases: {
      create: (d) => api.purchases.create(d as Parameters<typeof api.purchases.create>[0]),
    },
    treasury: {
      create: (d) => api.treasury.create(d as Parameters<typeof api.treasury.create>[0]),
      update: (d) => api.treasury.update(d as Parameters<typeof api.treasury.update>[0]),
      delete: (d) => api.treasury.remove((d as { id: string }).id),
    },
    employees: {
      create: (d) => api.employees.create(d as Parameters<typeof api.employees.create>[0]),
      update: (d) => api.employees.update(d as Parameters<typeof api.employees.update>[0]),
      delete: (d) => api.employees.remove((d as { id: string }).id),
    },
    attendance: {
      create: (d) => api.attendance.create(d as Parameters<typeof api.attendance.create>[0]),
      update: (d) => api.attendance.update(d as Parameters<typeof api.attendance.update>[0]),
      delete: (d) => api.attendance.remove((d as { id: string }).id),
    },
    loans: {
      create: (d) => api.loans.create(d as Parameters<typeof api.loans.create>[0]),
      delete: (d) => api.loans.remove((d as { id: string }).id),
    },
    shifts: {},
    tables: {
      create: (d) => api.tables.create(d as Parameters<typeof api.tables.create>[0]),
      update: (d) => api.tables.update(d as Parameters<typeof api.tables.update>[0]),
      delete: (d) => api.tables.remove((d as { id: string }).id),
    },
    notifications: {
      create: (d) => api.notifications.create(d as Parameters<typeof api.notifications.create>[0]),
      update: (d) => api.notifications.update(d as Parameters<typeof api.notifications.update>[0]),
    },
    gamingDevices: {
      create: (d) => api.gaming.createDevice(d as Parameters<typeof api.gaming.createDevice>[0]),
      update: (d) => api.gaming.updateDevice(d as Parameters<typeof api.gaming.updateDevice>[0]),
      delete: (d) => api.gaming.removeDevice((d as { id: string }).id),
    },
    gamingSessions: {
      create: (d) => api.gaming.createSession(d as Parameters<typeof api.gaming.createSession>[0]),
      update: (d) => api.gaming.updateSession(d as Parameters<typeof api.gaming.updateSession>[0]),
    },
    settings: {
      update: (d) => api.settings.update(d as Parameters<typeof api.settings.update>[0]),
    },
  };

  const entityHandlers = entityMap[entity];
  if (!entityHandlers) throw new Error(`Unknown entity: ${entity}`);
  const handler = entityHandlers[operation];
  if (!handler) throw new Error(`Unknown operation ${operation} for entity ${entity}`);
  await handler(data);
}

export async function pullServerChanges(): Promise<boolean> {
  if (!isOnline()) return false;
  try {
    const lastSync = (await idbGetMeta('lastSyncAt') as string) || new Date(0).toISOString();
    const changes = await api.sync.pull(lastSync);

    const storeMap: Record<string, string> = {
      categories: 'categories',
      menuItems: 'menuItems',
      orders: 'orders',
      warehouses: 'warehouses',
      inventory: 'inventory',
      stockMovements: 'stockMovements',
      customers: 'customers',
      suppliers: 'suppliers',
      purchases: 'purchases',
      treasury: 'treasury',
      employees: 'employees',
      attendance: 'attendance',
      loans: 'loans',
      shifts: 'shifts',
      tables: 'tables',
      notifications: 'notifications',
      gamingDevices: 'gamingDevices',
      gamingSessions: 'gamingSessions',
    };

    for (const [key, store] of Object.entries(storeMap)) {
      const items = changes[key] as { id: string }[] | undefined;
      if (items && items.length > 0) {
        await idbBulkPut(store as Parameters<typeof idbBulkPut>[0], items);
      }
    }

    currentStatus.lastSyncAt = new Date().toISOString();
    await idbSetMeta('lastSyncAt', currentStatus.lastSyncAt);
    return true;
  } catch (err) {
    console.error('Pull failed:', err);
    return false;
  }
}

export function initSyncService() {
  void migrateLegacySyncQueue().then(() => idbGetAllSyncQueue()).then(q => {
    updateCountsFromQueue(q);
    currentStatus.online = navigator.onLine;
    notifyListeners();
  });

  idbGetMeta('lastSyncAt').then(v => {
    currentStatus.lastSyncAt = (v as string) || null;
    notifyListeners();
  });

  window.addEventListener('online', async () => {
    currentStatus.online = true;
    notifyListeners();
    await processSyncQueue();
  });

  window.addEventListener('offline', () => {
    currentStatus.online = false;
    notifyListeners();
  });

  if (isOnline()) {
    void processSyncQueue();
  }
}
