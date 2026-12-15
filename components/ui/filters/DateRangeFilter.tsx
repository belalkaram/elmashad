
import React, { useState } from 'react';
import { CalendarDays, ChevronDown, X } from 'lucide-react';
import { Calendar } from './Calendar';
import { FloatingPanel, useFloatingPanel } from './FloatingPanel';
import { DATE_PRESETS, DateRange, formatDateKey, lastNDays } from '../../../utils/dateRange';

interface DateRangeFilterProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  label?: string;
  className?: string;
  /** Show the "last N days" field and day presets. Defaults to true. */
  showPresets?: boolean;
}

const sameRange = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to;

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  from, to, onChange, label, className = '', showPresets = true,
}) => {
  const { open, setOpen, pos, triggerRef, panelRef } = useFloatingPanel(340);
  const [draft, setDraft] = useState<DateRange>({ from, to });
  const [awaitingEnd, setAwaitingEnd] = useState(false);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [days, setDays] = useState('7');

  const toggle = () => {
    if (!open) {
      setDraft({ from, to });
      setAwaitingEnd(false);
    }
    setOpen(!open);
  };

  const apply = (next: DateRange) => {
    setDraft(next);
    onChange(next.from, next.to);
  };

  const handleDayClick = (key: string) => {
    if (!awaitingEnd) {
      setDraft({ from: key, to: key });
      setAwaitingEnd(true);
      return;
    }
    const start = draft.from;
    const next = key < start ? { from: key, to: start } : { from: start, to: key };
    setAwaitingEnd(false);
    apply(next);
  };

  const clear = () => {
    apply({ from: '', to: '' });
    setAwaitingEnd(false);
  };

  const hasValue = !!from || !!to;
  const text = !hasValue
    ? 'كل الفترات'
    : from && to && from !== to
      ? `${formatDateKey(from)}  ←  ${formatDateKey(to)}`
      : formatDateKey(from || to);

  const currentRange: DateRange = { from, to };

  return (
    <div className={`relative inline-flex ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        className={`group flex min-w-[210px] items-center gap-3 rounded-2xl border px-4 py-2.5 text-start transition-all active:scale-[0.98] ${
          open ? 'border-primary bg-primary/5 shadow-md' : 'border-cardAccent bg-background hover:border-primary/50'
        }`}
      >
        <CalendarDays size={18} className={open || hasValue ? 'text-primary' : 'text-secondary'} />
        <span className="flex min-w-0 flex-1 flex-col">
          {label && <span className="text-[9px] font-black uppercase tracking-wider text-secondary">{label}</span>}
          <span className="truncate text-xs font-black text-textPrimary" dir="ltr">{text}</span>
        </span>
        {hasValue && (
          <span
            role="button"
            aria-label="مسح الفلتر"
            onClick={(e) => { e.stopPropagation(); clear(); }}
            className="rounded-lg p-1 text-secondary hover:bg-red-500/10 hover:text-red-500"
          >
            <X size={13} />
          </span>
        )}
        <ChevronDown size={14} className={`text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <FloatingPanel panelRef={panelRef} pos={pos}>
          <div className="flex flex-col gap-4">
            {showPresets && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {DATE_PRESETS.map((p) => {
                    const active = sameRange(p.range(), currentRange);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { setAwaitingEnd(false); apply(p.range()); }}
                        className={`rounded-xl border px-3 py-2 text-[11px] font-black transition-all active:scale-95 ${
                          active
                            ? 'border-primary bg-primary text-white shadow-md'
                            : 'border-cardAccent bg-background text-textPrimary hover:border-primary/50'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 rounded-2xl border border-cardAccent bg-background p-2">
                  <span className="px-2 text-[11px] font-black text-secondary">آخر</span>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                    className="w-16 rounded-lg bg-surface px-2 py-1.5 text-center text-xs font-black text-textPrimary outline-none focus:ring-1 focus:ring-primary"
                  />
                  <span className="text-[11px] font-black text-secondary">يوم</span>
                  <button
                    type="button"
                    onClick={() => { setAwaitingEnd(false); apply(lastNDays(Number(days) || 1)); }}
                    className="ms-auto rounded-lg bg-primary/15 px-3 py-1.5 text-[11px] font-black text-primary transition-all hover:bg-primary hover:text-white"
                  >
                    تطبيق
                  </button>
                </div>
              </>
            )}

            <div className="border-t border-cardAccent pt-3">
              <Calendar
                from={draft.from}
                to={awaitingEnd ? '' : draft.to}
                hoverKey={hoverKey}
                onDayHover={setHoverKey}
                onDayClick={handleDayClick}
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-cardAccent pt-3">
              <p className="text-[10px] font-bold text-secondary">
                {awaitingEnd ? 'اختر تاريخ النهاية' : draft.from ? `${formatDateKey(draft.from)} → ${formatDateKey(draft.to || draft.from)}` : 'اختر تاريخ البداية'}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={clear} className="rounded-xl px-3 py-1.5 text-[11px] font-black text-secondary hover:bg-cardAccent">
                  مسح
                </button>
                <button type="button" onClick={() => setOpen(false)} className="rounded-xl bg-primary px-4 py-1.5 text-[11px] font-black text-white shadow-md transition-all hover:opacity-90">
                  تم
                </button>
              </div>
            </div>
          </div>
        </FloatingPanel>
      )}
    </div>
  );
};
