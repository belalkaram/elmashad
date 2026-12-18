
import React from 'react';
import { useToastStore, ToastType } from '../../store/toastStore';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

const STYLES: Record<ToastType, { icon: React.ReactNode; accent: string; bar: string; label: string }> = {
  success: {
    icon: <CheckCircle2 size={20} />,
    accent: 'text-accentGreen',
    bar: 'bg-accentGreen',
    label: 'تم',
  },
  error: {
    icon: <XCircle size={20} />,
    accent: 'text-red-500',
    bar: 'bg-red-500',
    label: 'خطأ',
  },
  warning: {
    icon: <AlertTriangle size={20} />,
    accent: 'text-primary',
    bar: 'bg-primary',
    label: 'تنبيه',
  },
  info: {
    icon: <Info size={20} />,
    accent: 'text-textPrimary',
    bar: 'bg-textPrimary',
    label: 'معلومة',
  },
};

/**
 * Single alert list for the whole app. Drops down from the top centre,
 * stays for a few seconds and slides back up. Fed by `useToastStore` / `notify`.
 */
export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useToastStore();

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-[400] flex flex-col items-center gap-2 px-3 pt-4"
    >
      {toasts.map((toast) => {
        const style = STYLES[toast.type];
        return (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`toast-item pointer-events-auto relative w-full max-w-[460px] overflow-hidden rounded-2xl border border-cardAccent bg-[var(--color-surface)] shadow-2xl ring-1 ring-black/5 ${toast.leaving ? 'toast-leave' : 'toast-enter'}`}
          >
            <div className="flex items-start gap-3 p-4">
              <div className={`mt-0.5 shrink-0 ${style.accent}`}>{style.icon}</div>
              <div className="min-w-0 flex-1">
                <p className={`text-[10px] font-black uppercase tracking-wider ${style.accent}`}>{style.label}</p>
                <p className="mt-0.5 break-words text-xs font-bold leading-relaxed text-textPrimary">{toast.message}</p>
              </div>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                aria-label="إغلاق"
                className="shrink-0 rounded-lg p-1 text-secondary transition-colors hover:bg-cardAccent hover:text-textPrimary"
              >
                <X size={14} />
              </button>
            </div>
            {!toast.leaving && (
              <div className="absolute inset-x-0 bottom-0 h-1 bg-cardAccent">
                <div
                  className={`toast-progress h-full ${style.bar}`}
                  style={{ animationDuration: `${toast.duration}ms` }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
