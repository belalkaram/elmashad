export function getRecordKey(item) {
  if (item.recordKey) return item.recordKey;
  const dataId = item.data && typeof item.data === 'object' ? item.data.id : undefined;
  return `${item.entity}:${dataId ?? item.id}`;
}

export function hasQueuedRecord(items, recordKey) {
  return items.some(item => getRecordKey(item) === recordKey);
}

export function isPermanentClientError(err) {
  if (!err || err.isNetworkError) return false;
  if (err.name === 'FeatureBlockedError') return false;
  const msg = String(err.message || '');
  if (msg.startsWith('Unknown entity:') || msg.startsWith('Unknown operation ')) {
    return true;
  }
  const status = Number(err.status || 0);
  return status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
}

export function canReassignOrderNumber(item) {
  return Boolean(
    item &&
      item.status === 'needs_review' &&
      (item.entity === 'orders' || item.entity === 'sales') &&
      item.operation === 'create' &&
      item.lastStatus === 409 &&
      item.lastCode === 'ORDER_NUMBER_CONFLICT'
  );
}

/**
 * Rewrites a conflicted order's queued create AND any queued updates/deletes
 * for that order, plus any queued treasury transactions referencing oldOrderId,
 * to use the newly allocated `newId` and `newOrderNumber`.
 */
export async function reassignQueuedOrderId(items, queueItemId, newId, newOrderNumber, store) {
  const item = items.find(q => q.id === queueItemId);
  if (!item || (item.entity !== 'orders' && item.entity !== 'sales') || !item.data || typeof item.data !== 'object') {
    return null;
  }

  const oldOrder = item.data;
  const oldOrderId = String(oldOrder.id || '');
  const oldOrderNumber = String(oldOrder.orderNumber || oldOrderId);
  const entityName = item.entity;
  const oldRecordKey = `${entityName}:${oldOrderId}`;
  const newRecordKey = `${entityName}:${newId}`;

  const updatedOrder = {
    ...oldOrder,
    id: newId,
    orderNumber: newOrderNumber,
    previousOrderNumber: oldOrder.previousOrderNumber || oldOrderNumber,
  };

  await store.save({
    ...item,
    recordKey: newRecordKey,
    data: updatedOrder,
    status: 'pending',
    retries: 0,
    lastError: undefined,
    lastStatus: undefined,
    lastCode: undefined,
  });

  // Migrate any other queued operations on the same order (updates/deletes) and treasury creates
  for (const q of items) {
    if (q.id === queueItemId) continue;

    if ((q.entity === 'orders' || q.entity === 'sales') && getRecordKey(q) === oldRecordKey) {
      const qData = q.data && typeof q.data === 'object' ? q.data : {};
      await store.save({
        ...q,
        recordKey: newRecordKey,
        data: { ...qData, id: newId },
      });
    } else if (
      q.entity === 'treasury' &&
      q.data &&
      typeof q.data === 'object' &&
      q.data.referenceId === oldOrderId
    ) {
      await store.save({
        ...q,
        data: {
          ...q.data,
          referenceId: newId,
          description: `Order #${newOrderNumber}`,
        },
      });
    }
  }

  return { oldOrderId, newOrder: updatedOrder };
}

/**
 * Migrates legacy queued `orders` / `shifts` / linked `treasury` items from D0/D1
 * into Batch 1 server endpoints:
 *  - `orders.create` -> `sales.create` preserving `it.totalItemPrice ?? it.unitPrice ?? it.basePrice`
 *  - `shifts.create` -> `shifts.open` preserving shift `id` so offline shift sales succeed
 *  - orphan `orders` update/delete & `shifts` update/delete -> removed (no infinite Unknown operation loop)
 *  - `treasury` rows linked to a migrated `orders.create` -> removed (sales endpoint creates them)
 */
export async function migrateLegacyQueueItems(queue, store) {
  const items = Array.isArray(queue) ? queue : [];
  if (items.length === 0) return;

  const migratedOrderIds = new Set();
  for (const item of items) {
    if (item.entity === 'orders' && item.operation === 'create') {
      const o = item.data && typeof item.data === 'object' ? item.data : {};
      if (!o.id) continue;
      migratedOrderIds.add(String(o.id));
      const lines = Array.isArray(o.items)
        ? o.items.map(it => ({
            menuItemId: it.menuItemId || it.id,
            variantId: it.selectedVariant?.id,
            addonIds: Array.isArray(it.selectedAddons) ? it.selectedAddons.map(a => a.id) : [],
            quantity: Number(it.quantity || 1),
            note: it.notes || '',
            unitPriceShown: it.totalItemPrice ?? it.unitPrice ?? it.basePrice,
          }))
        : [];
      const salePayload = {
        id: String(o.id),
        orderNumber: String(o.orderNumber || o.id),
        createdAt: o.createdAt || new Date().toISOString(),
        source: o.source || 'pos',
        lines,
        payment: {
          method: o.paymentMethod === 'card' ? 'instapay' : (o.paymentMethod || 'cash'),
          received: o.amountReceived,
        },
        customerId: o.customerId,
        orderType: o.type === 'dine-in' ? 'dine-in' : (o.type === 'customer' ? 'takeaway' : (o.type || 'takeaway')),
        discount: Number(o.discount || 0),
        shiftId: String(o.shiftId || ''),
      };
      await store.save({
        ...item,
        entity: 'sales',
        recordKey: `sales:${o.id}`,
        data: salePayload,
      });
    } else if (item.entity === 'shifts' && item.operation === 'create') {
      const s = item.data && typeof item.data === 'object' ? item.data : {};
      await store.save({
        ...item,
        entity: 'shifts',
        operation: 'open',
        recordKey: `shifts:${s.id || item.id}`,
        data: {
          id: s.id,
          startBalance: Number(s.startBalance || 0),
          ...(s.warehouseId ? { warehouseId: s.warehouseId } : {}),
        },
      });
    }
  }

  for (const q of items) {
    const d = q.data && typeof q.data === 'object' ? q.data : {};
    const isLinkedTreasury = q.entity === 'treasury' && d.referenceId && migratedOrderIds.has(String(d.referenceId));
    const isLegacyShiftMutation = q.entity === 'shifts' && (q.operation === 'update' || q.operation === 'delete');
    const isLegacyOrderMutation = q.entity === 'orders' && q.operation !== 'create';
    if (isLinkedTreasury || isLegacyShiftMutation || isLegacyOrderMutation) {
      await store.remove(q.id);
    }
  }
}

/**
 * Enqueues or compacts a local mutation against existing queued items for the same recordKey.
 * - If a record has an unsent `create` that was NEVER attempted (retries === 0) and is NOT in-flight,
 *   deleting it removes all queued operations for that record so it never resurrects on sync.
 * - If the `create` had retries > 0 (lost response) or is currently in-flight, we enqueue a `delete`
 *   so the server also deletes it if the earlier attempt succeeded.
 */
export async function applyMutationToQueue(items, mutation, store, inFlightKeys = new Set()) {
  const key = getRecordKey(mutation);
  const matching = items.filter(i => getRecordKey(i) === key);

  if (mutation.operation === 'delete') {
    const hasPendingCreate = matching.some(i => i.operation === 'create');
    if (hasPendingCreate && !inFlightKeys.has(key)) {
      const wasEverAttempted = matching.some(
        i => i.operation === 'create' && (i.retries || 0) > 0
      );
      for (const m of matching) {
        await store.remove(m.id);
      }
      if (!wasEverAttempted) {
        return { action: 'compacted_removed', recordKey: key };
      }
      // Create had been attempted before (lost response): fall through and enqueue `delete`
    }
  }

  const item = {
    id: mutation.id || `sq-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    recordKey: key,
    entity: mutation.entity,
    operation: mutation.operation,
    data: mutation.data,
    ...(mutation.ownerUserId ? { ownerUserId: mutation.ownerUserId } : {}),
    timestamp: mutation.timestamp || Date.now(),
    retries: 0,
    status: 'pending',
  };
  await store.save(item);
  return { action: 'enqueued', recordKey: key, item };
}

/**
 * Coordinates sync passes so triggers arriving mid-flight schedule another pass
 * immediately after the current pass finishes, while stopping when no progress
 * is made due to transient failures (so backoff can handle offline/down servers).
 */
export function createSyncDrainRunner({ isOnline, runPass, onTransientFailure }) {
  let isSyncing = false;
  let rerunRequested = false;
  let activePromise = null;

  const drain = async () => {
    if (!isOnline()) return;
    if (isSyncing) {
      rerunRequested = true;
      return activePromise;
    }

    isSyncing = true;
    activePromise = (async () => {
      try {
        let lastResult = null;
        do {
          rerunRequested = false;
          lastResult = await runPass();
          if (lastResult && lastResult.stoppedOnAuth) {
            break;
          }
          if (lastResult && lastResult.transientFailures > 0 && lastResult.processed === 0) {
            break;
          }
        } while (rerunRequested && isOnline());
        if (lastResult && !lastResult.stoppedOnAuth && lastResult.transientFailures > 0) {
          onTransientFailure?.(lastResult);
        }
      } finally {
        isSyncing = false;
        activePromise = null;
      }
    })();

    return activePromise;
  };

  return {
    trigger: drain,
    isRunning: () => isSyncing,
  };
}

/**
 * Processes pending sync queue items in timestamp order while preserving
 * per-record ordering and checking live store existence before & after execution
 * so items deleted mid-sync are never executed or re-saved.
 */
export async function processQueueItems(items, executor, store, authCtx = null) {
  const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
  const blockedKeys = new Set();

  for (const item of sorted) {
    if (item.status === 'needs_review') {
      blockedKeys.add(getRecordKey(item));
    }
  }

  let processed = 0;
  let transientFailures = 0;
  let stoppedOnAuth = false;

  for (const item of sorted) {
    if (item.status === 'needs_review') continue;

    // D1-R2-3a: Check live store before executing in case this item was deleted while an earlier item ran
    const currentAll = await store.all();
    const liveItem = currentAll.find(x => x.id === item.id);
    if (!liveItem || liveItem.status === 'needs_review') continue;

    const key = getRecordKey(liveItem);
    if (blockedKeys.has(key)) {
      continue;
    }

    if (
      liveItem.ownerUserId &&
      authCtx?.userId &&
      authCtx?.role !== 'admin' &&
      authCtx?.role !== 'manager' &&
      liveItem.ownerUserId !== authCtx.userId
    ) {
      blockedKeys.add(key);
      continue;
    }

    try {
      await executor(liveItem);
      await store.remove(liveItem.id);
      processed += 1;
    } catch (err) {
      if (Number(err?.status) === 401) {
        stoppedOnAuth = true;
        break;
      }
      if (err && err.name === 'FeatureBlockedError') {
        blockedKeys.add(key);
        continue;
      }

      blockedKeys.add(key);

      // D1-R2-3a: Never re-save if the item was deleted concurrently while in-flight
      const stillPresent = (await store.all()).some(x => x.id === liveItem.id);
      if (!stillPresent) {
        continue;
      }

      if (isPermanentClientError(err)) {
        const updated = {
          ...liveItem,
          recordKey: key,
          status: 'needs_review',
          lastError: err?.message || `HTTP ${err?.status}`,
          lastStatus: Number(err?.status || 400),
          lastCode: err?.code,
          failedAt: Date.now(),
        };
        await store.save(updated);
      } else {
        transientFailures += 1;
        const updated = {
          ...liveItem,
          recordKey: key,
          status: 'pending',
          retries: (liveItem.retries || 0) + 1,
          lastError: err?.message || 'Network/Server error',
          lastStatus: err?.status ? Number(err.status) : undefined,
        };
        await store.save(updated);
      }
    }
  }

  const remaining = await store.all();
  const pendingCount = remaining.filter(i => i.status !== 'needs_review').length;
  const needsReviewCount = remaining.filter(i => i.status === 'needs_review').length;

  return {
    processed,
    transientFailures,
    stoppedOnAuth,
    pendingCount,
    needsReviewCount,
  };
}
