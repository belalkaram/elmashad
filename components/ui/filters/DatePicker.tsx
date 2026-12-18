
import React from 'react';
import { CalendarDays, ChevronDown, X } from 'lucide-react';
import { Calendar } from './Calendar';
import { FloatingPanel, useFloatingPanel } from './FloatingPanel';
import { addDaysToKey, formatDateKey, todayKey } from '../../../utils/dateRange';

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  allowClear?: boolean;
  className?: string;
}

/** Single-day picker with a styled calendar (replaces the native date input). */
export const DatePicker: React.FC<DatePickerProps> = ({
  value, onChange, label, placeholder = 'اختر التاريخ', allowClear = true, className = '',
}) => {
  const { open, setOpen, pos, triggerRef, panelRef } = useFloatingPanel(300);

  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
  };

  return (
    <div className={`relative inline-flex min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        className={`group flex w-full min-w-[170px] items-center gap-3 rounded-2xl border px-4 py-2.5 text-start transition-all active:scale-[0.98] ${
          open ? 'border-primary bg-primary/5 shadow-md' : 'border-cardAccent bg-background hover:border-primary/50'
        }`}
      >
        <CalendarDays size={18} className={value ? 'text-primary' : 'text-secondary'} />
        <span className="flex min-w-0 flex-1 flex-col">
          {label && <span className="text-[9px] font-black uppercase tracking-wider text-secondary">{label}</span>}
          <span className={`truncate text-xs font-black ${value ? 'text-textPrimary' : 'text-secondary'}`} dir="ltr">
            {value ? formatDateKey(value) : placeholder}
          </span>
        </span>
        {allowClear && value && (
          <span
            role="button"
            aria-label="مسح التاريخ"
            onClick={(e) => { e.stopPropagation(); onChange(''); }}
            className="rounded-lg p-1 text-secondary hover:bg-red-500/10 hover:text-red-500"
          >
            <X size={13} />
          </span>
        )}
        <ChevronDown size={14} className={`text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <FloatingPanel panelRef={panelRef} pos={pos}>
          <Calendar from={value} onDayClick={pick} />
          <div className="mt-3 flex gap-2 border-t border-cardAccent pt-3">
            {[
              { label: 'اليوم', key: todayKey() },
              { label: 'أمس', key: addDaysToKey(todayKey(), -1) },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => pick(q.key)}
                className="flex-1 rounded-xl border border-cardAccent bg-background px-3 py-2 text-[11px] font-black text-textPrimary transition-all hover:border-primary/50"
              >
                {q.label}
              </button>
            ))}
          </div>
        </FloatingPanel>
      )}
    </div>
  );
};
