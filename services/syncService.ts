import { api, SyncQueueItem, isOnline } from './api';
import {
  idbGetAllSyncQueue, idbAddToSyncQueue, idbRemoveFromSyncQueue,
  idbGetMeta, idbSetMeta, idbBulkPut, saveAllToOfflineDB, idbPut, idbDelete
} from './offlineDB';
import { applyMutationToQueue, getRecordKey, hasQueuedRecord, processQueueItems } from './syncQueueLogic.mjs';

let isSyncing = false;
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
  const item = queue.find(q => q.id === queueItemId);
  if (!item || item.entity !== 'orders' || !item.data || typeof item.data !== 'object') return null;

  const oldOrder = item.data as Record<string, unknown>;
  const oldOrderId = String(oldOrder.id || '');
  const oldOrderNumber = String(oldOrder.orderNumber || oldOrderId);
  const updatedOrder = {
    ...oldOrder,
    id: newId,
    orderNumber: newOrderNumber,
    previousOrderNumber: oldOrder.previousOrderNumber || oldOrderNumber,
  };

  await idbDelete('orders', oldOrderId);
  await idbPut('orders', updatedOrder);

  const newRecordKey = `orders:${newId}`;
  await idbAddToSyncQueue({
    ...item,
    recordKey: newRecordKey,
    data: updatedOrder,
    status: 'pending',
    retries: 0,
    lastError: undefined,
    lastStatus: undefined,
    lastCode: undefined,
  });

  // Update any queued treasury transaction referencing the old order id
  for (const q of queue) {
    if (
      q.entity === 'treasury' &&
      q.data &&
      typeof q.data === 'object' &&
      (q.data as { referenceId?: string }).referenceId === oldOrderId
    ) {
      await idbAddToSyncQueue({
        ...q,
        data: {
          ...(q.data as Record<string, unknown>),
          referenceId: newId,
          description: `Order #${newOrderNumber}`,
        },
      });
    }
  }

  const updatedQueue = await idbGetAllSyncQueue();
  updateCountsFromQueue(updatedQueue);
  notifyListeners();
  if (isOnline()) {
    await processSyncQueue();
  }
  return { oldOrderId, newOrder: updatedOrder };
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

export async function processSyncQueue(): Promise<void> {
  if (isSyncing || !isOnline()) return;
  isSyncing = true;
  currentStatus.syncing = true;
  currentStatus.error = null;
  notifyListeners();

  try {
    const queue = await idbGetAllSyncQueue();
    if (queue.length === 0) {
      currentStatus.pendingCount = 0;
      currentStatus.needsReviewCount = 0;
      consecutiveTransientFailures = 0;
      return;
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
    currentStatus.lastSyncAt = new Date().toISOString();
    await idbSetMeta('lastSyncAt', currentStatus.lastSyncAt);

    if (result.transientFailures > 0 && result.pendingCount > 0) {
      consecutiveTransientFailures += 1;
      scheduleRetry();
    } else {
      consecutiveTransientFailures = 0;
    }
  } catch (err) {
    currentStatus.error = (err as Error).message;
  } finally {
    isSyncing = false;
    currentStatus.syncing = false;
    notifyListeners();
  }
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
    orders: {
      create: (d) => api.orders.create(d as Parameters<typeof api.orders.create>[0]),
      update: (d) => {
        const o = d as { id: string } & Record<string, unknown>;
        return api.orders.update(o.id, o);
      },
      delete: (d) => api.orders.remove((d as { id: string }).id),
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
    stockMovements: {
      create: (d) => api.stockMovements.create(d as Parameters<typeof api.stockMovements.create>[0]),
      delete: (d) => api.stockMovements.remove((d as { id: string }).id),
    },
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
      delete: (d) => api.purchases.remove((d as { id: string }).id),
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
    shifts: {
      create: (d) => api.shifts.create(d as Parameters<typeof api.shifts.create>[0]),
      update: (d) => api.shifts.update(d as Parameters<typeof api.shifts.update>[0]),
    },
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
  idbGetAllSyncQueue().then(q => {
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
