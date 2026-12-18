
import React, { useEffect, useRef } from 'react';
import { useConfirmStore } from '../../store/confirmStore';
import { AlertTriangle, HelpCircle } from 'lucide-react';

/**
 * App-wide confirmation dialog, driven by `confirmAsync` from store/confirmStore.
 * Centered modal; Escape cancels, Enter confirms.
 */
export const ConfirmDialog: React.FC = () => {
  const request = useConfirmStore((s) => s.request);
  const respond = useConfirmStore((s) => s.respond);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!request) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') respond(false);
      if (e.key === 'Enter') respond(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, respond]);

  if (!request) return null;

  const danger = request.danger ?? true;
  const title = request.title ?? 'تأكيد';
  const confirmText = request.confirmText ?? 'تأكيد';
  const cancelText = request.cancelText ?? 'إلغاء';

  return (
    <div className="fixed inset-0 z-[450] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-fade-in" onMouseDown={() => respond(false)}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] overflow-hidden rounded-3xl border border-cardAccent bg-[var(--color-surface)] shadow-2xl animate-slide-up"
      >
        <div className="p-6">
          <div className="flex items-start gap-4">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${danger ? 'bg-red-500/10 text-red-500' : 'bg-primary/10 text-primary'}`}>
              {danger ? <AlertTriangle size={22} /> : <HelpCircle size={22} />}
            </div>
            <div className="min-w-0 flex-1">
              <h3 id="confirm-title" className="text-sm font-black text-textPrimary">{title}</h3>
              <p id="confirm-message" className="mt-1 whitespace-pre-line break-words text-xs font-bold leading-relaxed text-secondary">
                {request.message}
              </p>
            </div>
          </div>
        </div>
        <div className="flex gap-3 border-t border-cardAccent bg-cardAccent/20 p-4">
          <button
            type="button"
            onClick={() => respond(false)}
            className="flex-1 rounded-2xl border border-cardAccent py-2.5 text-xs font-black text-textPrimary transition-colors hover:bg-cardAccent"
          >
            {cancelText}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => respond(true)}
            className={`flex-1 rounded-2xl py-2.5 text-xs font-black text-white shadow-lg transition-opacity hover:opacity-90 ${danger ? 'bg-red-500' : 'bg-primary'}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
