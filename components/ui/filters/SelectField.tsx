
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
  /** Explicit options. Native <option> children are also accepted and converted. */
  options?: SelectOption[];
  children?: React.ReactNode;
  label?: string;
  placeholder?: string;
  icon?: LucideIcon;
  className?: string;
  minWidth?: number;
}

const textOf = (node: React.ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
  return '';
};

/** Reads <option> elements (including ones produced by map()) into SelectOption entries. */
const optionsFromChildren = (children: React.ReactNode): SelectOption[] =>
  React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement(child) || child.type !== 'option') return [];
    const props = child.props as { value?: string | number; children?: React.ReactNode };
    const label = textOf(props.children);
    return [{ value: String(props.value ?? label), label }];
  });

/** Styled dropdown that replaces native <select> in filter bars. */
export const SelectField: React.FC<SelectFieldProps> = ({
  value, onChange, options: explicit, children, label, placeholder = 'الكل', icon: Icon, className = '', minWidth = 190,
}) => {
  const { open, setOpen, pos, triggerRef, panelRef } = useFloatingPanel(Math.max(minWidth, 220));
  const parsed = explicit ?? optionsFromChildren(children);
  const options = parsed.filter((o) => o.value !== '');
  // A native empty-value option (e.g. "كل الحسابات") replaces the default placeholder text.
  const emptyLabel = parsed.find((o) => o.value === '')?.label || placeholder;
  const selected = options.find((o) => o.value === value);
  const hasValue = !!value && !!selected;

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
            {selected ? selected.label : emptyLabel}
          </span>
        </span>
        <ChevronDown size={14} className={`text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <FloatingPanel panelRef={panelRef} pos={pos}>
          <div role="listbox" className="flex max-h-72 flex-col gap-1 overflow-y-auto pe-1">
            {[{ value: '', label: emptyLabel } as SelectOption, ...options].map((o) => {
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
