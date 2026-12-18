import { DateRangeFilter } from '../../components/ui/filters/DateRangeFilter';
import { FilterBar } from '../../components/ui/filters/FilterBar';
import { DateRange, isInRange } from '../../utils/dateRange';
import { SelectField } from '../../components/ui/filters/SelectField';
// المخزون - حركة المخزن
import React, { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { useLanguage } from '../../context/LanguageContext';
import { TrendingUp, TrendingDown, Search, Package } from 'lucide-react';

const MOVEMENT_LABELS: Record<string, { ar: string; en: string }> = {
    opening: { ar: 'رصيد افتتاحي', en: 'Opening' },
    purchase: { ar: 'مشتريات', en: 'Purchase' },
    purchase_void: { ar: 'إلغاء شراء', en: 'Purchase Void' },
    sale: { ar: 'مبيعات', en: 'Sale' },
    void: { ar: 'استرجاع بيع', en: 'Sale Void' },
    transfer: { ar: 'تحويل مخزني', en: 'Transfer' },
    transfer_in: { ar: 'تحويل وارد', en: 'Transfer In' },
    transfer_out: { ar: 'تحويل صادر', en: 'Transfer Out' },
    adjustment: { ar: 'تسوية جرد', en: 'Adjustment' },
    production: { ar: 'إنتاج', en: 'Production' },
};

const StockMovement: React.FC = () => {
    const { inventory, stockMovements, warehouses } = useData();
    const { language } = useLanguage();

    const [searchQuery, setSearchQuery] = useState('');
    const [range, setRange] = useState<DateRange>({ from: '', to: '' });
    const [filterType, setFilterType] = useState<string>('all');

    const movements = useMemo(() => {
        const mvts = (stockMovements || []).map((m) => {
            const item = inventory.find(i => i.id === m.itemId);
            const itemName = item ? (language === 'ar' ? item.nameAr : item.nameEn) : (language === 'ar' ? 'صنف محذوف' : 'Deleted Item');
            const warehouseName = warehouses.find(w => w.id === m.warehouseId)?.name || '-';
            const rawDelta = Number(m.delta ?? m.quantity ?? 0);
            const direction: 'in' | 'out' = rawDelta >= 0 ? 'in' : 'out';
            const absQty = Number(Math.abs(rawDelta).toFixed(3));
            const labelObj = MOVEMENT_LABELS[m.type];
            const typeLabel = labelObj ? (language === 'ar' ? labelObj.ar : labelObj.en) : m.type;
            return {
                id: m.id,
                date: m.date,
                createdAt: m.createdAt || m.date,
                direction,
                rawType: m.type,
                typeLabel,
                itemName,
                warehouseName,
                absQty,
                ref: m.notes || typeLabel,
            };
        });

        return mvts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }, [stockMovements, inventory, warehouses, language]);

    const filtered = movements.filter((m) => {
        if (!isInRange(m.createdAt, range)) return false;
        const q = searchQuery.toLowerCase();
        const matchesSearch = !q
            || m.itemName.toLowerCase().includes(q)
            || m.warehouseName.toLowerCase().includes(q)
            || m.typeLabel.toLowerCase().includes(q)
            || m.ref.toLowerCase().includes(q);
        const matchesType = filterType === 'all' || m.direction === filterType;
        return matchesSearch && matchesType;
    });

    const stats = useMemo(() => ({
        totalIn: Number(movements.filter(m => m.direction === 'in').reduce((s, m) => s + m.absQty, 0).toFixed(3)),
        totalOut: Number(movements.filter(m => m.direction === 'out').reduce((s, m) => s + m.absQty, 0).toFixed(3)),
        totalItems: inventory.length
    }), [movements, inventory]);

    return (
        <div className="space-y-8 pb-12 font-cairo">
            <div className="flex justify-between items-center flex-wrap gap-4">
                <h2 className="text-3xl font-black text-textPrimary">{language === 'ar' ? 'حركة المخزن' : 'Stock Movement'}</h2>
                <div className="flex gap-3">
                    <div className="relative"><Search className="absolute right-4 top-1/2 -translate-y-1/2 text-secondary" size={18} /><input type="text" placeholder={language === 'ar' ? 'بحث...' : 'Search...'} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="bg-surface border border-cardAccent rounded-2xl py-3 px-12 text-sm font-bold text-textPrimary w-48" /></div>
                    <SelectField value={filterType} onChange={(v: string) => setFilterType(v)}>
                        <option value="all">{language === 'ar' ? 'الكل' : 'All'}</option>
                        <option value="in">{language === 'ar' ? 'وارد' : 'In'}</option>
                        <option value="out">{language === 'ar' ? 'صادر' : 'Out'}</option>
                    </SelectField>
                </div>
            </div>

            <FilterBar resultCount={filtered.length} resultLabel="حركة" onReset={() => setRange({ from: '', to: '' })} dirty={!!range.from || !!range.to}>
                <DateRangeFilter label="تاريخ الحركة" from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
            </FilterBar>

            <div className="grid grid-cols-3 gap-6">
                <div className="bg-surface p-6 rounded-3xl border border-cardAccent"><div className="flex items-center gap-4"><div className="w-14 h-14 bg-accentGreen/10 rounded-2xl flex items-center justify-center"><TrendingUp className="text-accentGreen" size={24} /></div><div><p className="text-secondary text-xs font-bold">{language === 'ar' ? 'إجمالي الوارد' : 'Total In'}</p><p className="text-2xl font-black text-accentGreen">{stats.totalIn}</p></div></div></div>
                <div className="bg-surface p-6 rounded-3xl border border-cardAccent"><div className="flex items-center gap-4"><div className="w-14 h-14 bg-red-500/10 rounded-2xl flex items-center justify-center"><TrendingDown className="text-red-500" size={24} /></div><div><p className="text-secondary text-xs font-bold">{language === 'ar' ? 'إجمالي الصادر' : 'Total Out'}</p><p className="text-2xl font-black text-red-500">{stats.totalOut}</p></div></div></div>
                <div className="bg-surface p-6 rounded-3xl border border-cardAccent"><div className="flex items-center gap-4"><div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center"><Package className="text-primary" size={24} /></div><div><p className="text-secondary text-xs font-bold">{language === 'ar' ? 'عدد الأصناف' : 'Items'}</p><p className="text-2xl font-black text-primary">{stats.totalItems}</p></div></div></div>
            </div>

            <div className="bg-surface rounded-[32px] border border-cardAccent overflow-hidden">
                <table className="w-full">
                    <thead><tr className="border-b border-cardAccent bg-background/50">
                        <th className="text-right p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'التاريخ' : 'Date'}</th>
                        <th className="text-center p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'الاتجاه' : 'Direction'}</th>
                        <th className="text-center p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'النوع' : 'Type'}</th>
                        <th className="text-right p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'الصنف' : 'Item'}</th>
                        <th className="text-right p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'المخزن' : 'Warehouse'}</th>
                        <th className="text-right p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'الكمية' : 'Qty'}</th>
                        <th className="text-right p-5 text-[10px] font-black text-secondary uppercase">{language === 'ar' ? 'المرجع' : 'Reference'}</th>
                    </tr></thead>
                    <tbody>
                        {filtered.length === 0 ? <tr><td colSpan={7} className="p-12 text-center text-secondary">{language === 'ar' ? 'لا توجد حركات' : 'No movements'}</td></tr> :
                            filtered.slice(0, 200).map((m) => (
                                <tr key={m.id} className="border-b border-cardAccent/50 hover:bg-background/30">
                                    <td className="p-5 text-secondary">{new Date(m.createdAt || m.date).toLocaleDateString('ar-EG')}</td>
                                    <td className="p-5 text-center"><span className={`px-3 py-1 rounded-full text-xs font-black ${m.direction === 'in' ? 'bg-accentGreen/10 text-accentGreen' : 'bg-red-500/10 text-red-500'}`}>{m.direction === 'in' ? (language === 'ar' ? 'وارد' : 'In') : (language === 'ar' ? 'صادر' : 'Out')}</span></td>
                                    <td className="p-5 text-center text-xs font-bold text-textPrimary">{m.typeLabel}</td>
                                    <td className="p-5 font-bold text-textPrimary">{m.itemName}</td>
                                    <td className="p-5 text-secondary text-sm font-bold">{m.warehouseName}</td>
                                    <td className={`p-5 font-black ${m.direction === 'in' ? 'text-accentGreen' : 'text-red-500'}`}>{m.direction === 'in' ? '+' : '-'}{m.absQty}</td>
                                    <td className="p-5 text-secondary text-sm">{m.ref}</td>
                                </tr>
                            ))}
                    </tbody>
                </table>
                {filtered.length > 200 && (
                    <div className="p-4 text-center text-xs font-bold text-secondary border-t border-cardAccent">
                        {language === 'ar' ? `يتم عرض أحدث 200 حركة من إجمالي ${filtered.length}` : `Showing latest 200 of ${filtered.length} movements`}
                    </div>
                )}
            </div>
        </div>
    );
};

export default StockMovement;
