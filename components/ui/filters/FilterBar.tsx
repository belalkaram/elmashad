
import React from 'react';
import { RotateCcw } from 'lucide-react';

interface FilterBarProps {
  children: React.ReactNode;
  /** Number of rows that match the current filters, shown at the end of the bar. */
  resultCount?: number;
  resultLabel?: string;
  /** Called by the reset button. The button is hidden when not provided. */
  onReset?: () => void;
  /** True when any filter differs from its default; enables the reset button. */
  dirty?: boolean;
  className?: string;
}

/** Shared layout for a row of filters on a page. */
export const FilterBar: React.FC<FilterBarProps> = ({
  children, resultCount, resultLabel = 'نتيجة', onReset, dirty = false, className = '',
}) => (
  <div className={`flex flex-wrap items-end gap-3 rounded-[28px] border border-cardAccent bg-surface/70 p-4 shadow-sm backdrop-blur-sm font-cairo ${className}`}>
    {children}
    <div className="ms-auto flex items-center gap-3 self-center">
      {resultCount !== undefined && (
        <span className="rounded-full bg-primary/10 px-3 py-1 text-[11px] font-black text-primary">
          {resultCount} {resultLabel}
        </span>
      )}
      {onReset && dirty && (
        <button
          type="button"
          onClick={onReset}
          className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-black text-secondary transition-colors hover:bg-cardAccent hover:text-textPrimary"
        >
          <RotateCcw size={13} /> إعادة ضبط
        </button>
      )}
    </div>
  </div>
);
