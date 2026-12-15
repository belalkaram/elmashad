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
  const status = Number(err.status || 0);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * Enqueues or compacts a local mutation against existing queued items for the same recordKey.
 * If a record has an unsent `create` (not currently in-flight) and is deleted, all queued
 * operations for that record are removed so the deleted record never resurrects on sync.
 */
export async function applyMutationToQueue(items, mutation, store, inFlightKeys = new Set()) {
  const key = getRecordKey(mutation);
  const matching = items.filter(i => getRecordKey(i) === key);

  if (mutation.operation === 'delete') {
    const hasPendingCreate = matching.some(i => i.operation === 'create');
    if (hasPendingCreate && !inFlightKeys.has(key)) {
      for (const m of matching) {
        await store.remove(m.id);
      }
      return { action: 'compacted_removed', recordKey: key };
    }
  }

  const item = {
    id: mutation.id || `sq-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    recordKey: key,
    entity: mutation.entity,
    operation: mutation.operation,
    data: mutation.data,
    timestamp: mutation.timestamp || Date.now(),
    retries: 0,
    status: 'pending',
  };
  await store.save(item);
  return { action: 'enqueued', recordKey: key, item };
}

/**
 * Processes pending sync queue items in timestamp order while preserving
 * per-record ordering and moving permanent 4xx errors to `needs_review`.
 * Transient network/5xx errors retry without limit.
 */
export async function processQueueItems(items, executor, store) {
  const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
  const blockedKeys = new Set();

  for (const item of sorted) {
    if (item.status === 'needs_review') {
      blockedKeys.add(getRecordKey(item));
    }
  }

  let processed = 0;
  let transientFailures = 0;

  for (const item of sorted) {
    if (item.status === 'needs_review') continue;

    const key = getRecordKey(item);
    if (blockedKeys.has(key)) {
      continue;
    }

    try {
      await executor(item);
      await store.remove(item.id);
      processed += 1;
    } catch (err) {
      if (err && err.name === 'FeatureBlockedError') {
        blockedKeys.add(key);
        continue;
      }

      blockedKeys.add(key);

      if (isPermanentClientError(err)) {
        const updated = {
          ...item,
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
          ...item,
          recordKey: key,
          status: 'pending',
          retries: (item.retries || 0) + 1,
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
    pendingCount,
    needsReviewCount,
  };
}
