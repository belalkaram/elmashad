import type { SyncQueueItem } from './api';

export function getRecordKey(item: Pick<SyncQueueItem, 'entity' | 'data' | 'recordKey'> & { id?: string }): string;
export function hasQueuedRecord(items: SyncQueueItem[], recordKey: string): boolean;
export function isPermanentClientError(err: unknown): boolean;

export function applyMutationToQueue(
  items: SyncQueueItem[],
  mutation: {
    id?: string;
    recordKey?: string;
    entity: string;
    operation: 'create' | 'update' | 'delete';
    data: unknown;
    timestamp?: number;
  },
  store: {
    save: (item: SyncQueueItem) => Promise<void>;
    remove: (id: string) => Promise<void>;
  },
  inFlightKeys?: Set<string>
): Promise<{ action: 'compacted_removed' | 'enqueued'; recordKey: string; item?: SyncQueueItem }>;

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
