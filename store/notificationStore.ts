import { create } from 'zustand';
import { api } from '../services/api';
import { notify } from './toastStore';
import type { Notification } from '../types';

interface NotificationState {
  items: Notification[];
  /** Replaces the list (app start). Nothing is announced. */
  seed: (items: Notification[]) => void;
  /** Fetches the latest list and announces what is new. */
  refresh: (language: 'ar' | 'en') => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  clear: () => Promise<void>;
}

// Ignores a slow answer to an older request, and any answer that a read or clear made out of date.
let version = 0;

export const useNotificationStore = create<NotificationState>((set, get) => {
  /** Shows the change at once and puts the list back if the server refuses it. */
  const change = async (next: Notification[], save: () => Promise<unknown>) => {
    const before = get().items;
    version += 1;
    set({ items: next });
    try {
      await save();
    } catch (err) {
      set({ items: before });
      notify.error((err as Error)?.message || 'تعذر حفظ التغيير');
    }
  };

  return {
    items: [],
    seed: items => { version += 1; set({ items }); },
    refresh: async language => {
      if (!navigator.onLine) return;
      const mine = ++version;
      const items = await api.notifications.list().catch(() => null);
      if (!items || mine !== version) return;
      const newest = get().items[0]?.createdAt ?? '';
      const fresh = items.filter(n => !n.isRead && !n.isOwn && n.createdAt > newest);
      set({ items });
      if (fresh.length === 1) {
        const [n] = fresh;
        notify[n.type]?.(language === 'ar' ? n.titleAr : n.titleEn);
      } else if (fresh.length > 1) {
        notify.info(language === 'ar' ? `عندك ${fresh.length} إشعارات جديدة` : `${fresh.length} new notifications`);
      }
    },
    markRead: async id => {
      if (get().items.find(n => n.id === id)?.isRead !== false) return;
      await change(get().items.map(n => (n.id === id ? { ...n, isRead: true } : n)), () => api.notifications.markRead(id));
    },
    markAllRead: () => change(get().items.map(n => ({ ...n, isRead: true })), api.notifications.markAllRead),
    clear: () => change([], api.notifications.clear),
  };
});
