import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ClipboardList, Package, Settings2, ShoppingBag, Trash2, Wallet } from 'lucide-react';
import { FloatingPanel, useFloatingPanel } from './ui/filters/FloatingPanel';
import { useLanguage } from '../context/LanguageContext';
import { NOTIFICATION_TYPE_BY_ID } from '../core/notifications.mjs';
import { useNotificationStore } from '../store/notificationStore';
import type { Notification } from '../types';

const REFRESH_MS = 60_000;

const GROUP_ICON = { sales: ShoppingBag, stock: Package, cash: Wallet };
const TONE: Record<Notification['type'], string> = {
  info: 'bg-primary/10 text-primary',
  success: 'bg-accentGreen/10 text-accentGreen',
  warning: 'bg-amber-500/10 text-amber-500',
  error: 'bg-red-500/10 text-red-500',
};

function timeAgo(value: string, language: 'ar' | 'en') {
  const minutes = Math.round((new Date(value).getTime() - Date.now()) / 60_000);
  const format = new Intl.RelativeTimeFormat(language === 'ar' ? 'ar-EG' : 'en', { numeric: 'auto' });
  if (minutes > -60) return format.format(Math.min(0, minutes), 'minute');
  if (minutes > -24 * 60) return format.format(Math.round(minutes / 60), 'hour');
  return format.format(Math.round(minutes / 1440), 'day');
}

/** Bell with the unread count. `className` lets the POS bar style it like its own buttons. */
export const NotificationBell: React.FC<{ className?: string }> = ({
  className = 'relative h-10 w-10 flex items-center justify-center rounded-xl bg-background text-secondary hover:text-primary transition-colors border border-cardAccent shrink-0',
}) => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const navigate = useNavigate();
  const { items, refresh, markRead, markAllRead, clear } = useNotificationStore();
  const { open, setOpen, pos, triggerRef, panelRef } = useFloatingPanel(380);
  const unread = items.filter(n => !n.isRead).length;

  // Kept up to date while the screen is visible, and at once when a push message reaches this device.
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') void refresh(language); };
    const onMessage = (event: MessageEvent) => { if (event.data?.type === 'NOTIFICATION_RECEIVED') check(); };
    const timer = window.setInterval(check, REFRESH_MS);
    document.addEventListener('visibilitychange', check);
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, [refresh, language]);

  const go = (path: string) => { setOpen(false); navigate(path); };
  const label = ar ? 'الإشعارات' : 'Notifications';

  return (
    <>
      <button
        ref={triggerRef} type="button" className={className} aria-expanded={open} title={label}
        aria-label={unread ? `${label} (${unread} ${ar ? 'غير مقروء' : 'unread'})` : label}
        onClick={() => { if (!open) void refresh(language); setOpen(!open); }}
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="absolute -top-1.5 -end-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-black text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <FloatingPanel panelRef={panelRef} pos={pos}>
          <div dir={ar ? 'rtl' : 'ltr'} role="dialog" aria-label={label}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-black text-textPrimary">{label}</h2>
              <div className="flex items-center gap-1">
                {unread > 0 && (
                  <button onClick={() => void markAllRead()} className="flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-black text-primary">
                    <CheckCheck size={16} /> {ar ? 'قراءة الكل' : 'Mark all read'}
                  </button>
                )}
                {items.length > 0 && (
                  <button onClick={() => void clear()} aria-label={ar ? 'مسح القائمة عندي' : 'Clear my list'} title={ar ? 'مسح القائمة عندي' : 'Clear my list'}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-secondary hover:text-red-500">
                    <Trash2 size={17} />
                  </button>
                )}
                <button onClick={() => go('/settings/notifications')} aria-label={ar ? 'إعدادات الإشعارات' : 'Notification settings'} title={ar ? 'إعدادات الإشعارات' : 'Notification settings'}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-secondary hover:text-primary">
                  <Settings2 size={17} />
                </button>
              </div>
            </div>

            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center text-secondary">
                <Bell size={30} />
                <p className="text-sm font-black text-textPrimary">{ar ? 'مافيش إشعارات' : 'No notifications'}</p>
                <p className="text-xs font-bold">{ar ? 'أي حركة مهمة في البيع والمخزون والورديات هتظهر هنا.' : 'Important sales, stock and shift activity shows up here.'}</p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {items.map(n => {
                  const group = NOTIFICATION_TYPE_BY_ID.get(n.kind)?.group;
                  const Icon = group ? GROUP_ICON[group] : ClipboardList;
                  return (
                    <li key={n.id}>
                      <button onClick={() => { void markRead(n.id); go(n.url); }}
                        className={`flex w-full items-start gap-3 rounded-2xl p-3 text-start transition-colors hover:bg-background ${n.isRead ? '' : 'bg-primary/5'}`}>
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${TONE[n.type] ?? TONE.info}`}><Icon size={18} /></span>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm text-textPrimary ${n.isRead ? 'font-bold' : 'font-black'}`}>{ar ? n.titleAr : n.titleEn}</span>
                          <span className="mt-0.5 block break-words text-xs font-bold leading-relaxed text-secondary">{ar ? n.messageAr : n.messageEn}</span>
                          <span className="mt-1 block text-xs font-bold text-secondary opacity-80">{timeAgo(n.createdAt, language)}</span>
                        </span>
                        {!n.isRead && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-hidden />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </FloatingPanel>
      )}
    </>
  );
};
