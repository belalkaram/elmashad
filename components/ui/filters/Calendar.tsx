
import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { todayKey } from '../../../utils/dateRange';

interface CalendarProps {
  from: string;
  to?: string;
  onDayClick: (key: string) => void;
  /** Hover preview while choosing the end of a range. */
  hoverKey?: string | null;
  onDayHover?: (key: string | null) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

// Egyptian week starts on Saturday: Sat, Sun, Mon, Tue, Wed, Thu, Fri.
const WEEKDAY_OFFSET = (dayIndex: number) => (dayIndex + 1) % 7;

const anchorOf = (from?: string, to?: string) => {
  const key = from || to || todayKey();
  const [y, m] = key.split('-').map(Number);
  return { year: y, month: m - 1 };
};

export const Calendar: React.FC<CalendarProps> = ({ from, to, onDayClick, hoverKey, onDayHover }) => {
  const [view, setView] = useState(() => anchorOf(from, to));
  const today = todayKey();

  const weekdayLabels = useMemo(() => Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 6 + i).toLocaleDateString('ar-EG', { weekday: 'short' })
  ), []);

  const title = new Date(view.year, view.month, 1).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });

  const cells = useMemo(() => {
    const first = new Date(view.year, view.month, 1);
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const lead = WEEKDAY_OFFSET(first.getDay());
    const list: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= daysInMonth; d++) list.push(keyOf(view.year, view.month, d));
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [view]);

  const shift = (delta: number) => {
    setView((v) => {
      const d = new Date(v.year, v.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  // While the end is not chosen yet, preview the range up to the hovered day.
  const previewEnd = to ? to : (from && hoverKey && hoverKey >= from ? hoverKey : '');

  return (
    <div className="w-full select-none" dir="rtl">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={() => shift(-1)} className="rounded-xl p-2 text-secondary transition-colors hover:bg-cardAccent hover:text-textPrimary" aria-label="الشهر السابق">
          <ChevronRight size={16} />
        </button>
        <p className="text-xs font-black text-textPrimary">{title}</p>
        <button type="button" onClick={() => shift(1)} className="rounded-xl p-2 text-secondary transition-colors hover:bg-cardAccent hover:text-textPrimary" aria-label="الشهر التالي">
          <ChevronLeft size={16} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 pb-2">
        {weekdayLabels.map((w) => (
          <span key={w} className="text-center text-[10px] font-black text-secondary">{w}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1" onMouseLeave={() => onDayHover?.(null)}>
        {cells.map((key, i) => {
          if (!key) return <span key={`e-${i}`} />;
          const isStart = key === from;
          const isEnd = !!to && key === to;
          const inRange = !!from && !!previewEnd && key > from && key < previewEnd;
          const isToday = key === today;
          const selected = isStart || isEnd;
          const day = Number(key.slice(8));

          const rangeBg = inRange
            ? 'bg-primary/15'
            : (isStart && previewEnd && previewEnd > from) ? 'bg-gradient-to-l from-transparent to-primary/15'
            : (isEnd && from && from < key) ? 'bg-gradient-to-r from-transparent to-primary/15'
            : '';

          return (
            <div key={key} className={`relative flex items-center justify-center ${rangeBg}`}>
              <button
                type="button"
                onClick={() => onDayClick(key)}
                onMouseEnter={() => onDayHover?.(key)}
                className={`h-9 w-9 rounded-xl text-xs font-black transition-all active:scale-90 ${
                  selected
                    ? 'bg-primary text-white shadow-md'
                    : inRange
                      ? 'text-textPrimary hover:bg-primary/25'
                      : 'text-textPrimary hover:bg-cardAccent'
                } ${isToday && !selected ? 'ring-1 ring-primary/60' : ''}`}
              >
                {day}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
