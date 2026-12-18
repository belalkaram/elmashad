
import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  duration: number;
  leaving: boolean;
}

interface ToastState {
  toasts: Toast[];
  addToast: (message: string, type?: ToastType, duration?: number) => void;
  removeToast: (id: string) => void;
}

const MAX_VISIBLE = 4;
const DEFAULT_DURATION = 3500;
const EXIT_DURATION = 300;

const hideTimers = new Map<string, ReturnType<typeof setTimeout>>();
const exitTimers = new Map<string, ReturnType<typeof setTimeout>>();

const clearTimers = (id: string) => {
  const hide = hideTimers.get(id);
  if (hide) clearTimeout(hide);
  hideTimers.delete(id);
  const exit = exitTimers.get(id);
  if (exit) clearTimeout(exit);
  exitTimers.delete(id);
};

export const useToastStore = create<ToastState>((set, get) => {
  const finallyRemove = (id: string) => {
    clearTimers(id);
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  };

  // Starts the exit animation first, then removes the toast from the list.
  const dismiss = (id: string) => {
    const current = get().toasts.find((t) => t.id === id);
    if (!current || current.leaving) return;
    const hide = hideTimers.get(id);
    if (hide) clearTimeout(hide);
    hideTimers.delete(id);
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
    }));
    exitTimers.set(id, setTimeout(() => finallyRemove(id), EXIT_DURATION));
  };

  return {
    toasts: [],
    addToast: (message, type = 'success', duration = DEFAULT_DURATION) => {
      const text = String(message ?? '');
      // Avoid stacking the exact same message twice while it is still visible.
      const duplicate = get().toasts.find((t) => t.message === text && t.type === type && !t.leaving);
      if (duplicate) {
        const oldTimer = hideTimers.get(duplicate.id);
        if (oldTimer) clearTimeout(oldTimer);
        hideTimers.set(duplicate.id, setTimeout(() => dismiss(duplicate.id), duration));
        return;
      }

      const id = Math.random().toString(36).substring(2, 9);
      const toast: Toast = { id, message: text, type, duration, leaving: false };
      set((state) => {
        const next = [...state.toasts, toast];
        // Drop the oldest visible toasts when the stack is full.
        const overflow = next.filter((t) => !t.leaving).length - MAX_VISIBLE;
        if (overflow > 0) {
          const victims = next.filter((t) => !t.leaving).slice(0, overflow);
          victims.forEach((v) => clearTimers(v.id));
          return { toasts: next.filter((t) => !victims.includes(t)) };
        }
        return { toasts: next };
      });
      hideTimers.set(id, setTimeout(() => dismiss(id), duration));
    },
    removeToast: (id) => dismiss(id),
  };
});

/**
 * Shared notifier for every page and service. Works outside React components too,
 * e.g. `notify.error('...')` inside handlers or print helpers.
 */
export const notify = {
  success: (message: string, duration?: number) => useToastStore.getState().addToast(message, 'success', duration),
  error: (message: string, duration?: number) => useToastStore.getState().addToast(message, 'error', duration),
  warning: (message: string, duration?: number) => useToastStore.getState().addToast(message, 'warning', duration),
  info: (message: string, duration?: number) => useToastStore.getState().addToast(message, 'info', duration),
};
