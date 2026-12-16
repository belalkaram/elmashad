import type { SyncQueueItem } from './api';

export function getRecordKey(item: Pick<SyncQueueItem, 'entity' | 'data' | 'recordKey'> & { id?: string }): string;
export function hasQueuedRecord(items: SyncQueueItem[], recordKey: string): boolean;
export function isPermanentClientError(err: unknown): boolean;
export function canReassignOrderNumber(item: SyncQueueItem): boolean;

export function migrateLegacyQueueItems(
  queue: SyncQueueItem[],
  store: {
    save: (item: SyncQueueItem) => Promise<void>;
    remove: (id: string) => Promise<void>;
  }
): Promise<void>;

export function reassignQueuedOrderId(
  items: SyncQueueItem[],
  queueItemId: string,
  newId: string,
  newOrderNumber: string,
  store: {
    save: (item: SyncQueueItem) => Promise<void>;
  }
): Promise<{ oldOrderId: string; newOrder: Record<string, unknown> } | null>;

export function applyMutationToQueue(
  items: SyncQueueItem[],
  mutation: {
    id?: string;
    recordKey?: string;
    entity: string;
    operation: 'create' | 'update' | 'delete';
    data: unknown;
    ownerUserId?: string;
    timestamp?: number;
  },
  store: {
    save: (item: SyncQueueItem) => Promise<void>;
    remove: (id: string) => Promise<void>;
  },
  inFlightKeys?: Set<string>
): Promise<{ action: 'compacted_removed' | 'enqueued'; recordKey: string; item?: SyncQueueItem }>;

export interface SyncPassResult {
  processed: number;
  transientFailures: number;
  stoppedOnAuth?: boolean;
  pendingCount: number;
  needsReviewCount: number;
}

export function createSyncDrainRunner(opts: {
  isOnline: () => boolean;
  runPass: () => Promise<SyncPassResult>;
  onTransientFailure?: (result: SyncPassResult) => void;
}): {
  trigger: () => Promise<void>;
  isRunning: () => boolean;
};

export function processQueueItems(
  items: SyncQueueItem[],
  executor: (item: SyncQueueItem) => Promise<void>,
  store: {
    all: () => Promise<SyncQueueItem[]> | SyncQueueItem[];
    save: (item: SyncQueueItem) => Promise<void>;
    remove: (id: string) => Promise<void>;
  },
  authCtx?: { userId?: string; role?: string } | null
): Promise<SyncPassResult>;
