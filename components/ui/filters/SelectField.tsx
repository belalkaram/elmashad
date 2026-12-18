
import React from 'react';
import { Check, ChevronDown, LucideIcon } from 'lucide-react';
import { FloatingPanel, useFloatingPanel } from './FloatingPanel';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SelectFieldProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  label?: string;
  placeholder?: string;
  icon?: LucideIcon;
  className?: string;
  minWidth?: number;
}

/** Styled dropdown that replaces native <select> in filter bars. */
export const SelectField: React.FC<SelectFieldProps> = ({
  value, onChange, options, label, placeholder = 'الكل', icon: Icon, className = '', minWidth = 190,
}) => {
  const { open, setOpen, pos, triggerRef, panelRef } = useFloatingPanel(Math.max(minWidth, 220));
  const selected = options.find((o) => o.value === value);
  const hasValue = !!value;

  return (
    <div className={`relative inline-flex ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{ minWidth }}
        className={`group flex items-center gap-3 rounded-2xl border px-4 py-2.5 text-start transition-all active:scale-[0.98] ${
          open ? 'border-primary bg-primary/5 shadow-md' : 'border-cardAccent bg-background hover:border-primary/50'
        }`}
      >
        {Icon && <Icon size={17} className={hasValue ? 'text-primary' : 'text-secondary'} />}
        <span className="flex min-w-0 flex-1 flex-col">
          {label && <span className="text-[9px] font-black uppercase tracking-wider text-secondary">{label}</span>}
          <span className={`truncate text-xs font-black ${hasValue ? 'text-textPrimary' : 'text-secondary'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown size={14} className={`text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <FloatingPanel panelRef={panelRef} pos={pos}>
          <div role="listbox" className="flex max-h-72 flex-col gap-1 overflow-y-auto pe-1">
            {[{ value: '', label: placeholder } as SelectOption, ...options].map((o) => {
              const active = o.value === value;
              return (
                <button
                  key={o.value || '__all'}
                  role="option"
                  aria-selected={active}
                  type="button"
                  onClick={() => { onChange(o.value); setOpen(false); }}
                  className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start text-xs font-black transition-colors ${
                    active ? 'bg-primary text-white shadow-md' : 'text-textPrimary hover:bg-cardAccent'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.hint && <span className={`text-[10px] ${active ? 'text-white/80' : 'text-secondary'}`}>{o.hint}</span>}
                  {active && <Check size={14} className="shrink-0" />}
                </button>
              );
            })}
          </div>
        </FloatingPanel>
      )}
    </div>
  );
};
