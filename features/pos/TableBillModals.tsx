import React, { useState } from 'react';
import { Banknote, Coins, Minus, Plus, Smartphone } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Atoms';
import type { CartItem, Order, Table } from '../../types';
import { equalShares, hasTab, linesTotal, tabLines, takeLines } from './tableTabs';

interface SplitProps {
  ar: boolean;
  currency: string;
  table: Table;
  lines: CartItem[];
  methods: { id: Order['paymentMethod']; disabled?: boolean }[];
  onPay: (method: Order['paymentMethod'], taken: CartItem[]) => void | Promise<void>;
  onClose: () => void;
}

const METHOD: Record<Order['paymentMethod'], { ar: string; en: string; icon: typeof Coins }> = {
  cash: { ar: 'نقدي', en: 'Cash', icon: Coins },
  instapay: { ar: 'InstaPay', en: 'InstaPay', icon: Smartphone },
  credit: { ar: 'آجل', en: 'Credit', icon: Banknote },
};

/** Split a table's bill: pay some of the items now, the rest stays on the table. */
export const SplitBillModal: React.FC<SplitProps> = ({ ar, currency, table, lines, methods, onPay, onClose }) => {
  const [picks, setPicks] = useState<number[]>(() => lines.map(() => 0));
  const [people, setPeople] = useState(2);
  const pick = (i: number, value: number) => setPicks(p => p.map((v, j) => (j === i ? Math.max(0, Math.min(lines[i].quantity, value)) : v)));
  const picked = takeLines(lines, picks);
  const taken = picked.ok ? picked.value : [];
  const total = linesTotal(lines);

  return (
    <Modal isOpen onClose={onClose}>
      <Modal.Header title={ar ? `تقسيم حساب ${table.name}` : `Split bill: ${table.name}`}
        subtitle={ar ? 'حدد ما يدفعه هذا الشخص الآن، والباقي يبقى على الطاولة' : 'Select what this guest pays now; the rest stays on the table'} />
      <Modal.Body>
        <div className="space-y-2">
          {lines.map((l, i) => {
            const details = [l.selectedVariant && (ar ? l.selectedVariant.nameAr : l.selectedVariant.nameEn), ...(l.selectedAddons ?? []).map(a => (ar ? a.nameAr : a.nameEn)), l.notes].filter(Boolean).join(' · ');
            return (
              <div key={i} className="flex items-center gap-2 bg-background border border-cardAccent rounded-xl px-3 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black truncate">{ar ? l.nameAr : l.nameEn}</p>
                  <p className="text-xs text-secondary font-bold truncate">{l.quantity} × {l.totalItemPrice.toFixed(2)}{details && ` · ${details}`}</p>
                </div>
                <button className="pos-round" aria-label={ar ? 'إنقاص' : 'Decrease'} disabled={picks[i] === 0} onClick={() => pick(i, picks[i] - 1)}><Minus size={14} /></button>
                <span className="w-7 text-center font-black">{picks[i]}</span>
                <button className="pos-round" aria-label={ar ? 'زيادة' : 'Increase'} disabled={picks[i] === l.quantity} onClick={() => pick(i, picks[i] + 1)}><Plus size={14} /></button>
                <button className="text-xs font-black text-primary px-2 py-2" onClick={() => pick(i, l.quantity)}>{ar ? 'الكل' : 'All'}</button>
              </div>
            );
          })}
        </div>
        <div className="mt-4 space-y-2">
          <div className="flex justify-between font-black"><span>{ar ? 'المحدد للدفع' : 'Selected to pay'}</span><span className="text-primary">{linesTotal(taken).toFixed(2)} {currency}</span></div>
          <div className="flex justify-between text-xs font-bold text-secondary"><span>{ar ? 'الباقي على الطاولة' : 'Left on the table'}</span><span>{(total - linesTotal(taken)).toFixed(2)} {currency}</span></div>
          <div className="flex items-center flex-wrap gap-2 text-xs font-bold text-secondary bg-background border border-cardAccent rounded-xl px-3 py-2">
            <span>{ar ? 'لو بالتساوي على' : 'Evenly between'}</span>
            <input aria-label={ar ? 'عدد الأشخاص' : 'Number of guests'} inputMode="numeric" className="w-12 text-center bg-surface rounded-lg py-1 text-textPrimary font-black"
              value={people || ''} onChange={e => setPeople(Math.min(50, Number(e.target.value.replace(/\D/g, '')) || 0))} />
            <span>{ar ? 'أشخاص، على كل واحد' : 'guests, each pays'} <b className="text-textPrimary">{equalShares(total, people)[0].toFixed(2)} {currency}</b></span>
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer>
        <div className="flex gap-2 w-full">
          {methods.map(({ id, disabled }) => {
            const Icon = METHOD[id].icon;
            return <Button key={id} fullWidth variant={id === 'cash' ? 'primary' : 'outline'} disabled={disabled || taken.length === 0} onClick={() => onPay(id, taken)}><Icon size={16} /> {METHOD[id][ar ? 'ar' : 'en']}</Button>;
          })}
        </div>
      </Modal.Footer>
    </Modal>
  );
};

interface PickProps {
  ar: boolean;
  currency: string;
  mode: 'merge' | 'transfer';
  table: Table;
  tables: Table[];
  onPick: (tableId: string) => void;
  onClose: () => void;
}

/** Choose the other table for a merge (tables with an open bill) or a transfer (empty tables). */
export const TablePickModal: React.FC<PickProps> = ({ ar, currency, mode, table, tables, onPick, onClose }) => {
  const merge = mode === 'merge';
  const list = tables.filter(t => t.id !== table.id && (merge ? hasTab(t) : t.status !== 'occupied' && !hasTab(t)));
  return (
    <Modal isOpen onClose={onClose}>
      <Modal.Header
        title={merge ? (ar ? `دمج طاولة في ${table.name}` : `Merge a table into ${table.name}`) : (ar ? `نقل حساب ${table.name}` : `Transfer ${table.name}'s bill`)}
        subtitle={merge ? (ar ? 'أصناف الطاولة المختارة تنتقل هنا وتصبح هي فارغة' : 'The chosen table’s items move here and it becomes free') : (ar ? 'اختر طاولة فارغة' : 'Choose a free table')} />
      <Modal.Body>
        {list.length === 0 ? (
          <p className="text-center py-8 text-secondary font-bold">{merge ? (ar ? 'لا توجد طاولات أخرى عليها حساب مفتوح' : 'No other table has an open bill') : (ar ? 'لا توجد طاولات فارغة' : 'No free tables')}</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {list.map(t => (
              <button key={t.id} onClick={() => onPick(t.id)} className="bg-background border border-cardAccent rounded-xl px-3 py-3 text-sm font-black hover:border-primary transition-colors">
                {t.name}
                <span className="block text-[10px] font-bold text-secondary mt-0.5">
                  {t.areaType === 'outdoor' ? (ar ? 'خارجي (Outdoor)' : 'Outdoor') : (ar ? 'داخلي (Indoor)' : 'Indoor')}
                </span>
                {hasTab(t) && <span className="block text-xs text-primary mt-1">{linesTotal(tabLines(t)).toFixed(2)} {currency}</span>}
              </button>
            ))}
          </div>
        )}
      </Modal.Body>
    </Modal>
  );
};
