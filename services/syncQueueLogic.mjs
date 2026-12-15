export function getRecordKey(item) {
  if (item.recordKey) return item.recordKey;
  const dataId = item.data && typeof item.data === 'object' ? item.data.id : undefined;
  return `${item.entity}:${dataId ?? item.id}`;
}

export function isPermanentClientError(err) {
  if (!err || err.isNetworkError) return false;
  if (err.name === 'FeatureBlockedError') return false;
  const status = Number(err.status || 0);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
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
