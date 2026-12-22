
import React, { useState } from 'react';
import { CheckSquare, Square, MinusSquare, Play, X } from 'lucide-react';
import { SelectField } from '../filters/SelectField';
import { confirmAsync } from '../../../store/confirmStore';
import { notify } from '../../../store/toastStore';

export interface BulkAction {
  value: string;
  label: string;
  /** Destructive actions ask for confirmation and use the danger style. */
  danger?: boolean;
  /** Runs once per selected id, in order. */
  run: (id: string) => void | Promise<void>;
  /** Confirmation text; receives the number of selected rows. */
  confirmMessage?: (count: number) => string;
}

interface BulkBarProps {
  selectedCount: number;
  allSelected: boolean;
  total: number;
  onToggleAll: () => void;
  onClear: () => void;
  selectedIds: string[];
  actions: BulkAction[];
  /** Name of the rows shown in messages, e.g. "عميل". */
  itemLabel?: string;
}

/** Toolbar shown above lists: select-all, selection count, and a bulk-action dropdown. */
export const BulkBar: React.FC<BulkBarProps> = ({
  selectedCount, allSelected, total, onToggleAll, onClear, selectedIds, actions, itemLabel = 'عنصر',
}) => {
  const [action, setAction] = useState('');
  const [busy, setBusy] = useState(false);

  const chosen = actions.find((a) => a.value === action);
  const canApply = !!chosen && selectedCount > 0 && !busy;

  const apply = async () => {
    if (!chosen || selectedCount === 0) return;
    const message = chosen.confirmMessage
      ? chosen.confirmMessage(selectedCount)
      : `هل تريد تنفيذ "${chosen.label}" على ${selectedCount} ${itemLabel}؟`;
    if (chosen.danger || chosen.confirmMessage) {
      const ok = await confirmAsync(message, { title: chosen.label, danger: !!chosen.danger, confirmText: chosen.label });
      if (!ok) return;
    }
    setBusy(true);
    let done = 0;
    let failed = 0;
    for (const id of selectedIds) {
      try {
        await chosen.run(id);
        done++;
      } catch {
        failed++;
      }
    }
    setBusy(false);
    onClear();
    setAction('');
    if (failed === 0) notify.success(`تم تنفيذ العملية على ${done} ${itemLabel}`);
    else notify.warning(`تم على ${done} ${itemLabel}، وفشل ${failed}`);
  };

  if (total === 0) return null;

  const Icon = allSelected ? CheckSquare : selectedCount > 0 ? MinusSquare : Square;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-cardAccent bg-surface/80 px-4 py-3 shadow-sm font-cairo">
      <button
        type="button"
        onClick={onToggleAll}
        className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-xs font-black text-textPrimary transition-colors hover:bg-cardAccent"
      >
        <Icon size={18} className={selectedCount > 0 ? 'text-primary' : 'text-secondary'} />
        {allSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
      </button>

      <span className={`rounded-full px-3 py-1 text-[11px] font-black ${selectedCount > 0 ? 'bg-primary/15 text-primary' : 'bg-cardAccent text-secondary'}`}>
        {selectedCount} محدد من {total}
      </span>

      {selectedCount > 0 && (
        <button type="button" onClick={onClear} className="flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-black text-secondary hover:bg-cardAccent hover:text-textPrimary">
          <X size={12} /> مسح التحديد
        </button>
      )}

      <div className="ms-auto flex items-center gap-2">
        <SelectField
          value={action}
          onChange={setAction}
          placeholder="اختر إجراء..."
          minWidth={180}
          options={actions.map((a) => ({ value: a.value, label: a.label }))}
        />
        <button
          type="button"
          onClick={() => void apply()}
          disabled={!canApply}
          className={`flex items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-black text-white shadow-md transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${chosen?.danger ? 'bg-red-500' : 'bg-primary'}`}
        >
          <Play size={13} /> {busy ? 'جارٍ التنفيذ...' : 'تطبيق'}
        </button>
      </div>
    </div>
  );
};

/** Checkbox for a single row. Clicks do not bubble into the row's own handlers. */
export const RowCheckbox: React.FC<{ checked: boolean; onToggle: () => void; label?: string }> = ({ checked, onToggle, label = 'تحديد' }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={label}
    onClick={(e) => { e.stopPropagation(); onToggle(); }}
    className={`flex h-6 w-6 items-center justify-center rounded-lg border-2 transition-all active:scale-90 ${
      checked ? 'border-primary bg-primary text-white' : 'border-cardAccent bg-background text-transparent hover:border-primary/60'
    }`}
  >
    <CheckSquare size={14} className={checked ? '' : 'opacity-0'} />
  </button>
);
