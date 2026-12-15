import type { SyncQueueItem } from './api';

export function getRecordKey(item: SyncQueueItem): string;
export function isPermanentClientError(err: unknown): boolean;
export function processQueueItems(
  items: SyncQueueItem[],
  executor: (item: SyncQueueItem) => Promise<void>,
  store: {
    all: () => Promise<SyncQueueItem[]> | SyncQueueItem[];
    save: (item: SyncQueueItem) => Promise<void>;
    remove: (id: string) => Promise<void>;
  }
): Promise<{
  processed: number;
  transientFailures: number;
  pendingCount: number;
  needsReviewCount: number;
}>;
