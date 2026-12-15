
import React, { useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { FloatingPanel, useFloatingPanel } from './FloatingPanel';

interface MonthPickerProps {
  /** 'YYYY-MM' */
  value: string;
  onChange: (value: string) => void;
  label?: string;
  className?: string;
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2024, i, 1).toLocaleDateString('ar-EG', { month: 'long' })
);

/** Month picker (YYYY-MM) with a year switcher, replacing native type="month" inputs. */
export const MonthPicker: React.FC<MonthPickerProps> = ({ value, onChange, label, className = '' }) => {
  const { open, setOpen, pos, triggerRef, panelRef } = useFloatingPanel(280);
  const [y, m] = value ? value.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
  const [viewYear, setViewYear] = useState(y);

  const toggle = () => {
    if (!open) setViewYear(y);
    setOpen(!open);
  };

  const shown = value
    ? new Date(y, m - 1, 1).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })
    : 'اختر الشهر';

  return (
    <div className={`relative inline-flex min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        className={`group flex w-full min-w-[190px] items-center gap-3 rounded-2xl border px-4 py-2.5 text-start transition-all active:scale-[0.98] ${
          open ? 'border-primary bg-primary/5 shadow-md' : 'border-cardAccent bg-background hover:border-primary/50'
        }`}
      >
        <CalendarDays size={18} className={value ? 'text-primary' : 'text-secondary'} />
        <span className="flex min-w-0 flex-1 flex-col">
          {label && <span className="text-[9px] font-black uppercase tracking-wider text-secondary">{label}</span>}
          <span className={`truncate text-xs font-black ${value ? 'text-textPrimary' : 'text-secondary'}`}>{shown}</span>
        </span>
        <ChevronDown size={14} className={`text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <FloatingPanel panelRef={panelRef} pos={pos}>
          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => setViewYear((v) => v - 1)} className="rounded-xl p-2 text-secondary hover:bg-cardAccent hover:text-textPrimary" aria-label="السنة السابقة">
              <ChevronRight size={16} />
            </button>
            <p className="text-xs font-black text-textPrimary">{viewYear}</p>
            <button type="button" onClick={() => setViewYear((v) => v + 1)} className="rounded-xl p-2 text-secondary hover:bg-cardAccent hover:text-textPrimary" aria-label="السنة التالية">
              <ChevronLeft size={16} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {MONTHS.map((name, i) => {
              const key = `${viewYear}-${String(i + 1).padStart(2, '0')}`;
              const active = value === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => { onChange(key); setOpen(false); }}
                  className={`rounded-xl px-2 py-2.5 text-[11px] font-black transition-all active:scale-95 ${
                    active ? 'bg-primary text-white shadow-md' : 'bg-background text-textPrimary hover:border-primary/50 border border-cardAccent'
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex justify-end border-t border-cardAccent pt-3">
            <button
              type="button"
              onClick={() => { const n = new Date(); onChange(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`); setOpen(false); }}
              className="rounded-xl px-3 py-1.5 text-[11px] font-black text-primary hover:bg-primary/10"
            >
              هذا الشهر
            </button>
          </div>
        </FloatingPanel>
      )}
    </div>
  );
};
