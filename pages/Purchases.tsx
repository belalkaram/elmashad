import { DateRangeFilter } from '../components/ui/filters/DateRangeFilter';
import { FilterBar } from '../components/ui/filters/FilterBar';
import { DateRange, isInRange } from '../utils/dateRange';
import { SelectField } from '../components/ui/filters/SelectField';
import React, { useState, useEffect, useMemo } from 'react';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { usePermissions } from '../security/usePermissions';
import { Purchase, PurchaseItem } from '../types';
import { Plus, XCircle, FileText, Ban } from 'lucide-react';
import { printPurchaseInvoice } from '../utils/printService';
import { notify } from '../store/toastStore';

const Purchases: React.FC = () => {
  const { purchases, addPurchase, voidPurchase, inventory, settings, suppliers, warehouses } = useData();
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const visiblePurchases = useMemo(
    () => purchases.filter((p) => isInRange(p.date, range)),
    [purchases, range]
  );
  const perms = usePermissions();
  const { t, language } = useLanguage();
  const currency = language === 'ar' ? settings.currencyAr : settings.currencyEn;

  const [showModal, setShowModal] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'instapay' | 'credit'>('cash');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [selectedInventoryId, setSelectedInventoryId] = useState('');
  const [quantity, setQuantity] = useState(0);
  const [cost, setCost] = useState(0);
  const [voidTarget, setVoidTarget] = useState<Purchase | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!warehouseId && warehouses.length > 0) {
      setWarehouseId(warehouses[0].id);
    }
  }, [warehouses, warehouseId]);

  const handleAddItem = () => {
    if (!selectedInventoryId || quantity <= 0 || cost <= 0) return;
    const invItem = inventory.find(i => i.id === selectedInventoryId);
    if (!invItem) return;
    const newItem: PurchaseItem = {
      inventoryItemId: selectedInventoryId,
      itemName: language === 'ar' ? invItem.nameAr : invItem.nameEn,
      quantity: Number(quantity),
      cost: Number(cost),
      total: Number(quantity) * Number(cost),
    };
    setPurchaseItems(prev => [...prev, newItem]);
    setSelectedInventoryId('');
    setQuantity(0);
    setCost(0);
  };

  const handleSavePurchase = async () => {
    if (purchaseItems.length === 0) {
      notify.error('أضف صنفًا واحدًا على الأقل');
      return;
    }
    if (paymentMethod === 'credit' && !supplierId) {
      notify.error('اختر المورد للشراء الآجل');
      return;
    }
    const targetWh = warehouseId || warehouses[0]?.id;
    if (!targetWh) {
      notify.error('اختر المخزن أولاً');
      return;
    }
    setSubmitting(true);
    try {
      await addPurchase({
        id: crypto.randomUUID(),
        supplierId: supplierId || undefined,
        supplierName: suppliers.find(s => s.id === supplierId)?.name,
        warehouseId: targetWh,
        invoiceNumber: invoiceNumber || `PUR-${Date.now()}`,
        date: new Date().toISOString().split('T')[0],
        items: purchaseItems,
        totalAmount: purchaseItems.reduce((s, i) => s + i.total, 0),
        paymentMethod,
      });
      notify.success('تم حفظ فاتورة الشراء وتحديث المخزون');
      setShowModal(false);
      setPurchaseItems([]);
      setInvoiceNumber('');
    } catch (err: any) {
      notify.error(err?.message || 'تعذر حفظ فاتورة الشراء');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    setSubmitting(true);
    try {
      await voidPurchase(voidTarget.id, voidReason.trim());
      notify.success('تم إلغاء فاتورة الشراء وعكس المخزون');
      setVoidTarget(null);
      setVoidReason('');
    } catch (err: any) {
      notify.error(err?.message || 'تعذر إلغاء الفاتورة');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintPurchase = (purchase: Purchase) => {
    printPurchaseInvoice({
      invoiceNumber: purchase.invoiceNumber || purchase.id.slice(-8),
      date: purchase.date,
      supplierName: purchase.supplierName || 'غير محدد',
      items: purchase.items.map(item => ({
        // Saved purchases keep only the item's id.
        name: item.itemName || inventory.find(i => i.id === item.inventoryItemId)?.nameAr || '-',
        quantity: item.quantity,
        price: item.cost,
        total: item.total,
      })),
      totalAmount: purchase.totalAmount,
      paymentMethod: purchase.paymentMethod,
      currency,
      settings,
      notes: purchase.notes,
    });
  };

  return (
    <div className="space-y-8 pb-12 font-cairo">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-black text-textPrimary">{t('purchases')}</h2>
          <p className="text-secondary text-xs mt-1 font-bold">توثيق فواتير المشتريات وتوريد المخزون</p>
        </div>
        {perms.can('purchases', 'create') && (
          <button onClick={() => setShowModal(true)} className="flex items-center gap-2 bg-primary text-background px-8 py-3.5 rounded-2xl hover:scale-105 transition-all glow-primary font-black text-sm">
            <Plus size={20} /> {t('addPurchase')}
          </button>
        )}
      </div>

      <FilterBar resultCount={visiblePurchases.length} resultLabel="فاتورة" onReset={() => setRange({ from: '', to: '' })} dirty={!!range.from || !!range.to}>
        <DateRangeFilter label="تاريخ الفاتورة" from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      </FilterBar>

      <div className="bg-surface rounded-[32px] border border-cardAccent overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="text-[10px] text-secondary uppercase bg-background/50 border-b border-cardAccent">
              <tr>
                <th className="px-8 py-6 font-black tracking-widest">{t('date')}</th>
                <th className="px-8 py-6 font-black tracking-widest">{t('supplier')}</th>
                <th className="px-8 py-6 font-black tracking-widest">{t('invoiceNum')}</th>
                <th className="px-8 py-6 font-black tracking-widest">الحالة</th>
                <th className="px-8 py-6 font-black tracking-widest text-left">{t('total')}</th>
                <th className="px-8 py-6 font-black tracking-widest text-left">{t('action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cardAccent">
              {visiblePurchases.map(p => (
                <tr key={p.id} className={`hover:bg-background/40 transition-colors group ${p.status === 'voided' ? 'opacity-60' : ''}`}>
                  <td className="px-8 py-6 font-bold text-textPrimary">{p.date}</td>
                  <td className="px-8 py-6 font-bold text-secondary">{p.supplierName || '-'}</td>
                  <td className="px-8 py-6 font-bold text-secondary">{p.invoiceNumber || '-'}</td>
                  <td className="px-8 py-6 font-bold">
                    {p.status === 'voided'
                      ? <span className="text-red-400">ملغاة ({p.voidReason})</span>
                      : <span className="text-accentGreen">مكتملة</span>}
                  </td>
                  <td className="px-8 py-6 text-left font-black text-accentGreen">{p.totalAmount.toLocaleString()} {currency}</td>
                  <td className="px-8 py-6">
                    <div className="flex gap-2">
                      {perms.can('purchases', 'print') && (
                        <button onClick={() => handlePrintPurchase(p)} className="p-3 bg-background border border-cardAccent text-primary rounded-xl hover:bg-primary hover:text-white transition-all" title="عرض PDF" aria-label="عرض PDF">
                          <FileText size={16} />
                        </button>
                      )}
                      {perms.can('purchases', 'void') && p.status !== 'voided' && (
                        <button onClick={() => { setVoidTarget(p); setVoidReason(''); }} className="p-3 bg-background border border-cardAccent text-red-500 rounded-xl hover:bg-red-500 hover:text-white transition-all" title="إلغاء">
                          <Ban size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6">
          <div className="bg-surface rounded-[40px] border border-cardAccent w-full max-w-2xl shadow-2xl p-10 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-8">
              <h3 className="text-2xl font-black text-textPrimary">{t('addPurchase')}</h3>
              <button onClick={() => setShowModal(false)} className="text-secondary hover:text-white transition-colors"><XCircle size={32} /></button>
            </div>
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-secondary uppercase tracking-widest mr-2">{t('supplier')}</label>
                  <SelectField value={supplierId} onChange={(v: string) => setSupplierId(v)} className="w-full">
                    <option value="">اختر مورد</option>
                    {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </SelectField>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-secondary uppercase tracking-widest mr-2">المخزن</label>
                  <SelectField value={warehouseId} onChange={(v: string) => setWarehouseId(v)} className="w-full">
                    {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </SelectField>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-secondary uppercase tracking-widest mr-2">{t('invoiceNum')}</label>
                  <input className="w-full p-4 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold" value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-secondary uppercase tracking-widest mr-2">طريقة الدفع</label>
                  <SelectField value={paymentMethod} onChange={(v: string) => setPaymentMethod(v as 'cash' | 'instapay' | 'credit')} className="w-full">
                    <option value="cash">نقدي (كاش)</option>
                    <option value="instapay">InstaPay</option>
                    <option value="credit">آجل (على المورد)</option>
                  </SelectField>
                </div>
              </div>

              <div className="bg-background rounded-3xl p-6 border border-cardAccent space-y-4">
                <h4 className="text-xs font-black text-primary uppercase">إضافة صنف للفاتورة</h4>
                <div className="grid grid-cols-2 gap-4">
                  <SelectField value={selectedInventoryId} onChange={(v: string) => setSelectedInventoryId(v)} className="w-full">
                    <option value="">اختر الصنف</option>
                    {inventory.map(inv => <option key={inv.id} value={inv.id}>{inv.nameAr}</option>)}
                  </SelectField>
                  <div className="flex gap-2">
                    <input type="number" placeholder="الكمية" className="w-full p-3 bg-surface border border-cardAccent rounded-xl text-xs font-bold text-textPrimary" value={quantity || ''} onChange={e => setQuantity(Number(e.target.value))} />
                    <input type="number" placeholder="السعر" className="w-full p-3 bg-surface border border-cardAccent rounded-xl text-xs font-bold text-textPrimary" value={cost || ''} onChange={e => setCost(Number(e.target.value))} />
                  </div>
                </div>
                <button onClick={handleAddItem} className="w-full py-3 bg-cardAccent/40 hover:bg-cardAccent/70 text-textPrimary rounded-xl text-xs font-black transition-all">إضافة للفاتورة</button>
              </div>

              <div className="space-y-2">
                {purchaseItems.map((item, idx) => (
                  <div key={idx} className="flex justify-between items-center p-4 bg-background rounded-2xl border border-cardAccent">
                    <div>
                      <p className="text-sm font-black text-textPrimary">{item.itemName}</p>
                      <p className="text-[10px] text-secondary">{item.quantity} وحدة × {item.cost}</p>
                    </div>
                    <p className="font-black text-primary">{item.total} {currency}</p>
                  </div>
                ))}
              </div>

              <button disabled={submitting} onClick={handleSavePurchase} className="w-full bg-primary text-background py-5 rounded-2xl font-black text-lg shadow-xl active:scale-95 transition-all mt-4 disabled:opacity-50">حفظ الفاتورة</button>
            </div>
          </div>
        </div>
      )}

      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6">
          <div className="bg-surface rounded-[32px] border border-cardAccent w-full max-w-md shadow-2xl p-8 space-y-4">
            <h3 className="text-xl font-black text-textPrimary">إلغاء فاتورة شراء #{voidTarget.invoiceNumber}</h3>
            <input
              className="w-full p-4 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
              placeholder="سبب الإلغاء (إجباري)"
              value={voidReason}
              onChange={e => setVoidReason(e.target.value)}
            />
            <div className="flex gap-3">
              <button onClick={() => setVoidTarget(null)} className="flex-1 py-3 bg-background rounded-xl text-secondary font-black">إلغاء</button>
              <button disabled={submitting || !voidReason.trim()} onClick={handleConfirmVoid} className="flex-1 py-3 bg-red-600 text-white rounded-xl font-black disabled:opacity-50">تأكيد الإلغاء</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Purchases;
