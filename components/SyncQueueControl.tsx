import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { Button } from './ui/Atoms';
import { Modal } from './ui/Modal';
import { getSyncQueueItems, processSyncQueue, retryQueueItem } from '../services/syncService';
import type { SyncQueueItem } from '../services/api';

interface SyncQueueControlProps {
  compact?: boolean;
}

export const SyncQueueControl: React.FC<SyncQueueControlProps> = ({ compact = false }) => {
  const { syncStatus, retryOrderWithNewNumber, dismissFailedOrder } = useData();
  const { userRole } = useAuth();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const isAdmin = userRole === 'admin' || userRole === 'manager';

  const [showModal, setShowModal] = useState(false);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  const [confirmDismissItem, setConfirmDismissItem] = useState<SyncQueueItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueueItems = async () => {
    const items = await getSyncQueueItems();
    setQueueItems(items);
  };

  useEffect(() => {
    if (showModal) {
      void loadQueueItems();
    }
  }, [showModal, syncStatus.pendingCount, syncStatus.needsReviewCount]);

  const hasIssues = syncStatus.needsReviewCount > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        title={ar ? 'حالة المزامنة وطابور الأوفلاين' : 'Sync status & offline queue'}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-black transition-colors shrink-0 ${
          hasIssues
            ? 'bg-red-500/15 border-red-500 text-red-500 hover:bg-red-500/25 animate-pulse'
            : !syncStatus.online
            ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
            : syncStatus.pendingCount > 0
            ? 'bg-primary/10 border-primary/40 text-primary'
            : 'bg-background border-cardAccent text-secondary hover:text-primary'
        }`}
      >
        {hasIssues ? (
          <AlertTriangle size={14} />
        ) : !syncStatus.online ? (
          <WifiOff size={14} />
        ) : syncStatus.syncing ? (
          <RefreshCw size={14} className="animate-spin" />
        ) : (
          <Wifi size={14} />
        )}

        {hasIssues ? (
          <span>
            {ar ? `لم تُرسل (${syncStatus.needsReviewCount})` : `Failed (${syncStatus.needsReviewCount})`}
          </span>
        ) : syncStatus.pendingCount > 0 ? (
          <span>
            {ar ? `معلّق (${syncStatus.pendingCount})` : `Pending (${syncStatus.pendingCount})`}
          </span>
        ) : !syncStatus.online ? (
          <span className={compact ? 'hidden sm:inline' : ''}>{ar ? 'أوفلاين' : 'Offline'}</span>
        ) : null}
      </button>

      {showModal && (
        <Modal isOpen onClose={() => { setShowModal(false); setConfirmDismissItem(null); }}>
          <Modal.Header
            title={ar ? 'طابور المزامنة والأوفلاين' : 'Offline Sync Queue'}
            subtitle={
              syncStatus.online
                ? (ar ? 'متصل بالسيرفر' : 'Online')
                : (ar ? 'غير متصل — محفوظ محليًا' : 'Offline — saved locally')
            }
          />
          <Modal.Body className="space-y-3 max-h-[60vh]">
            {confirmDismissItem ? (
              (() => {
                const d = (confirmDismissItem.data || {}) as { id?: string; orderNumber?: string; total?: number };
                const displayNum = d.orderNumber || d.id || confirmDismissItem.id;
                const amount = Number(d.total || 0);
                return (
                  <div className="p-4 rounded-xl border border-red-500/40 bg-red-500/10 space-y-3">
                    <p className="text-sm font-black text-red-400">
                      {ar ? 'تأكيد حذف عملية لم تُرسل' : 'Confirm deleting unsent operation'}
                    </p>
                    <p className="text-xs font-bold text-textPrimary">
                      {ar
                        ? `هل أنت متأكد من حذف الفاتورة رقم #${displayNum}${amount ? ` بمبلغ ${amount.toFixed(2)}` : ''} نهائيًا من الطابور؟`
                        : `Permanently delete unsent order #${displayNum}${amount ? ` (${amount.toFixed(2)})` : ''} from queue?`}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirmDismissItem(null)}
                      >
                        {ar ? 'إلغاء' : 'Cancel'}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busyId === confirmDismissItem.id}
                        onClick={async () => {
                          setBusyId(confirmDismissItem.id);
                          try {
                            await dismissFailedOrder(confirmDismissItem.id, d.id || '');
                            setConfirmDismissItem(null);
                            await loadQueueItems();
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        {ar ? 'تأكيد الحذف النهائي' : 'Confirm Delete'}
                      </Button>
                    </div>
                  </div>
                );
              })()
            ) : queueItems.length === 0 ? (
              <p className="text-xs font-bold text-secondary text-center py-6">
                {ar ? 'لا توجد عمليات معلّقة أو تحتاج مراجعة.' : 'No pending or failed operations.'}
              </p>
            ) : (
              queueItems.map(item => {
                const isNeedsReview = item.status === 'needs_review';
                const d = (item.data || {}) as {
                  id?: string;
                  orderNumber?: string;
                  previousOrderNumber?: string;
                  total?: number;
                };
                const dataId = d.orderNumber || d.id || item.id;
                const isOrderConflict =
                  isNeedsReview &&
                  item.entity === 'orders' &&
                  item.operation === 'create' &&
                  item.lastStatus === 409;

                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      isNeedsReview ? 'bg-red-500/5 border-red-500/30' : 'bg-background border-cardAccent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-textPrimary">
                          {item.entity} · {item.operation} (#{dataId})
                        </span>
                        {d.previousOrderNumber && (
                          <span className="block text-[10px] text-secondary font-bold">
                            {ar ? `الرقم السابق: #${d.previousOrderNumber}` : `Previous: #${d.previousOrderNumber}`}
                          </span>
                        )}
                        {typeof d.total === 'number' && (
                          <span className="block text-[11px] text-primary font-black">
                            {d.total.toFixed(2)}
                          </span>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                          isNeedsReview ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {isNeedsReview
                          ? (ar ? 'لم تُرسل — محتاج مراجعة' : 'Needs Review')
                          : (ar ? `محاولات: ${item.retries}` : `Retries: ${item.retries}`)}
                      </span>
                    </div>

                    {item.lastError && (
                      <p className="text-[11px] font-bold text-red-400 break-words">
                        {item.lastStatus ? `HTTP ${item.lastStatus}: ` : ''}{item.lastError}
                      </p>
                    )}

                    {isNeedsReview && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isOrderConflict ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.id}
                            onClick={async () => {
                              setBusyId(item.id);
                              try {
                                await retryOrderWithNewNumber(item.id);
                                await loadQueueItems();
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            {ar ? 'إرسال برقم جديد' : 'Send with new number'}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.id}
                            onClick={async () => {
                              setBusyId(item.id);
                              try {
                                await retryQueueItem(item.id);
                                await loadQueueItems();
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            {ar ? 'إعادة المحاولة' : 'Retry'}
                          </Button>
                        )}

                        {isAdmin && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busyId === item.id}
                            onClick={() => setConfirmDismissItem(item)}
                          >
                            {ar ? 'حذف من الطابور' : 'Dismiss'}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </Modal.Body>
          <Modal.Footer>
            <div className="flex items-center justify-between gap-2 w-full">
              <Button variant="outline" onClick={() => { setShowModal(false); setConfirmDismissItem(null); }}>
                {ar ? 'إغلاق' : 'Close'}
              </Button>
              {syncStatus.online && syncStatus.pendingCount > 0 && (
                <Button
                  onClick={async () => {
                    await processSyncQueue();
                    await loadQueueItems();
                  }}
                >
                  {ar ? 'مزامنة الآن' : 'Sync Now'}
                </Button>
              )}
            </div>
          </Modal.Footer>
        </Modal>
      )}
    </>
  );
};
