import { SelectField } from '../components/ui/filters/SelectField';
import { toDateKey, todayKey } from '../utils/dateRange';
import { DateRangeFilter } from '../components/ui/filters/DateRangeFilter';
import { confirmAsync } from '../store/confirmStore';

import React, { useState, useMemo } from 'react';
import { ORDER_TYPES, orderTypeLabel } from '../utils/orderType';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { usePermissions } from '../security/usePermissions';
import {
  Calendar, FileDown, Eye, Search,
  Filter, RotateCcw, User, FileText, Edit3,
  ShoppingBag, Banknote, CreditCard, Smartphone,
  CheckCircle2, XCircle, Clock, Package, X, Save, Trash2, History
} from 'lucide-react';
import { Order } from '../types';
import { ReceiptTemplate } from '../components/ReceiptTemplate';
import { Input, Button } from '../components/ui/Atoms';
import { Modal } from '../components/ui/Modal';
import { notify } from '../store/toastStore';
import { exportExcel } from '../utils/excel';
import { printTaxInvoiceA4, printThermalReceipt } from '../utils/printService';
import { getOrderDisplayNumber } from '../services/deviceIdentity';
import { isCountedSale } from '../core/salePayload.mjs';

const SALES_EDITS_KEY = 'elmashad-sales-invoice-edits';

interface InvoiceEditLog {
  id: string;
  orderId: string;
  editedBy: string;
  editedByRole: string;
  editedAt: string;
  changesSummary: string;
}

const readSalesEdits = (): InvoiceEditLog[] => {
  try {
    const raw = localStorage.getItem(SALES_EDITS_KEY);
    return raw ? (JSON.parse(raw) as InvoiceEditLog[]) : [];
  } catch {
    return [];
  }
};

const writeSalesEdits = (logs: InvoiceEditLog[]) => {
  localStorage.setItem(SALES_EDITS_KEY, JSON.stringify(logs.slice(0, 500)));
};

const paymentLabel = (method: string) => {
  if (method === 'cash') return 'نقدي';
  if (method === 'instapay') return 'InstaPay';
  if (method === 'credit') return 'آجل';
  return method;
};

const paymentColor = (method: string) => {
  if (method === 'cash') return 'text-accentGreen bg-accentGreen/10 border-accentGreen/20';
  if (method === 'instapay') return 'text-accentBlue bg-accentBlue/10 border-accentBlue/20';
  if (method === 'credit') return 'text-orange-400 bg-orange-400/10 border-orange-400/20';
  return 'text-secondary bg-cardAccent border-cardAccent';
};

const paymentIcon = (method: string) => {
  if (method === 'cash') return <Banknote size={11} />;
  if (method === 'instapay') return <Smartphone size={11} />;
  if (method === 'credit') return <CreditCard size={11} />;
  return <Banknote size={11} />;
};

const statusConfig: Record<string, { label: string; cls: string }> = {
  completed: { label: 'مكتمل', cls: 'text-accentGreen bg-accentGreen/10' },
  paid: { label: 'مدفوع', cls: 'text-accentGreen bg-accentGreen/10' },
  pending: { label: 'معلق', cls: 'text-orange-400 bg-orange-400/10' },
  cancelled: { label: 'ملغي', cls: 'text-red-400 bg-red-400/10' },
  voided: { label: 'ملغي', cls: 'text-red-400 bg-red-400/10' },
  preparing: { label: 'قيد التحضير', cls: 'text-accentBlue bg-accentBlue/10' },
  ready: { label: 'جاهز', cls: 'text-primary bg-primary/10' },
};

const Sales: React.FC = () => {
  const { orders, customers, settings, voidSale, changeSalePaymentMethod, unsyncedOrdersMap, activeShift } = useData();
  const { t, language } = useLanguage();
  const { userRole, user } = useAuth();
  const perms = usePermissions();
  const { isOn } = useFeatures();
  const currency = language === 'ar' ? settings.currencyAr : settings.currencyEn;

  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [viewOrder, setViewOrder] = useState<Order | null>(null);
  const [showEditsModal, setShowEditsModal] = useState(false);
  const [invoiceEditLogs, setInvoiceEditLogs] = useState<InvoiceEditLog[]>(() => readSalesEdits());
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidRestock, setVoidRestock] = useState(false);
  const [pmTarget, setPmTarget] = useState<Order | null>(null);
  const [pmNext, setPmNext] = useState<'cash' | 'instapay' | 'credit'>('cash');
  const [pmCustomerId, setPmCustomerId] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const filteredOrders = useMemo(() => {
    if (userRole === 'cashier' && !activeShift) return [];
    const fromDate = dateFrom;
    const toDate = dateTo;
    
    return [...orders]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .filter(order => {
        const q = searchQuery.toLowerCase();
        const matchesSearch =
          getOrderDisplayNumber(order).toLowerCase().includes(q) ||
          order.id.toLowerCase().includes(q) ||
          (order.customerName || '').includes(searchQuery) ||
          (order.performedBy?.name || '').includes(searchQuery);
        const matchesType = typeFilter === 'all' || order.type === typeFilter;
        const matchesPayment = paymentFilter === 'all' || order.paymentMethod === paymentFilter;
        const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
        const orderDate = order.createdAt.split('T')[0];
        const matchesDateFrom = !fromDate || orderDate >= fromDate;
        const matchesDateTo = !toDate || orderDate <= toDate;
        return matchesSearch && matchesType && matchesPayment && matchesStatus && matchesDateFrom && matchesDateTo;
      });
  }, [orders, searchQuery, typeFilter, paymentFilter, statusFilter, dateFrom, dateTo, userRole, activeShift]);

  const countedOrders = useMemo(() => filteredOrders.filter(isCountedSale), [filteredOrders]);
  const totalGross = countedOrders.reduce((a, o) => a + o.total, 0);
  const totalTax = countedOrders.reduce((a, o) => a + o.tax, 0);
  const totalNet = totalGross - totalTax;

  const resetFilters = () => {
    setSearchQuery(''); setDateFrom(''); setDateTo('');
    setTypeFilter('all'); setPaymentFilter('all'); setStatusFilter('all');
  };

  const handlePrint = (order: Order, type: 'a4' | 'thermal' = 'thermal') => {
    if (type === 'a4') printTaxInvoiceA4({ order, settings, currency, language });
    else printThermalReceipt({ order, settings, currency, language });
  };

  const visibleInvoiceEditLogs = useMemo(() => {
    if (userRole === 'cashier') {
      return invoiceEditLogs.filter(log => log.editedBy === (user || ''));
    }
    return invoiceEditLogs;
  }, [invoiceEditLogs, userRole, user]);

  const handleDeleteOrder = (order: Order) => {
    setVoidTarget(order);
    setVoidReason('');
    setVoidRestock(false);
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    setActionBusy(true);
    try {
      await voidSale(voidTarget.id, voidReason.trim(), voidRestock);
      notify.success(`تم إلغاء الفاتورة #${getOrderDisplayNumber(voidTarget)}`);
      setVoidTarget(null);
    } catch (err: any) {
      notify.error(err?.message || 'تعذر إلغاء الفاتورة');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmPmChange = async () => {
    if (!pmTarget) return;
    if (pmNext === 'credit' && !pmCustomerId) {
      notify.error('اختر العميل أولاً للتحويل إلى آجل');
      return;
    }
    setActionBusy(true);
    try {
      await changeSalePaymentMethod(pmTarget.id, pmNext, pmNext === 'credit' ? pmCustomerId : undefined);
      notify.success('تم تغيير طريقة الدفع بنجاح');
      setPmTarget(null);
    } catch (err: any) {
      notify.error(err?.message || 'تعذر تغيير طريقة الدفع');
    } finally {
      setActionBusy(false);
    }
  };

  const handleExportExcel = () => {
    const counted = filteredOrders.filter(o => o.status !== 'voided');
    const period = dateFrom || dateTo ? `${dateFrom || '...'} إلى ${dateTo || todayKey()}` : `حتى ${todayKey()}`;
    void exportExcel({
      fileName: `فواتير البيع - ${period}`,
      sheet: 'فواتير البيع',
      title: `${settings.restaurantNameAr} - فواتير البيع`,
      subtitle: period,
      columns: [
        { header: 'رقم الطلب', width: 14 }, { header: 'التاريخ', width: 14 }, { header: 'الوقت', width: 12 },
        { header: 'المسؤول', width: 18 }, { header: 'تفاصيل الطلب', width: 50 }, { header: 'نوع الخدمة', width: 18 },
        { header: 'اسم العميل', width: 20 }, { header: 'طريقة الدفع', width: 14 }, { header: 'الإجمالي', width: 14, kind: 'money' },
        { header: 'الضريبة', width: 12, kind: 'money' }, { header: 'الحالة', width: 12 },
      ],
      rows: filteredOrders.map(o => [
        getOrderDisplayNumber(o),
        toDateKey(o.createdAt),
        new Date(o.createdAt).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        o.performedBy?.name,
        o.items.map(i => `${i.nameAr || i.nameEn} ×${i.quantity}`).join('، '),
        orderTypeLabel(o),
        o.customerName,
        paymentLabel(o.paymentMethod),
        o.total,
        o.tax,
        statusConfig[o.status]?.label || o.status,
      ]),
      summary: [
        { label: 'فواتير سارية', value: counted.length },
        { label: 'إجمالي الفواتير السارية', value: counted.reduce((s, o) => s + o.total, 0), money: true },
      ],
    });
  };

  return (
    <div className="space-y-5 pb-10 font-cairo">

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-textPrimary">فواتير البيع</h2>
          <p className="text-secondary text-xs font-bold mt-0.5">إجمالي {filteredOrders.length} فاتورة</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setShowEditsModal(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-black transition-all bg-surface border-cardAccent text-secondary hover:text-textPrimary"
          >
            <History size={16} /> التعديلات
          </button>
          <button
            onClick={() => setShowFilters(p => !p)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-black transition-all ${showFilters ? 'bg-primary/10 border-primary text-primary' : 'bg-surface border-cardAccent text-secondary hover:text-textPrimary'}`}
          >
            <Filter size={16} /> فلترة
          </button>
          {perms.can('sales_invoices', 'export') && (
            <button onClick={handleExportExcel} className="flex items-center gap-2 bg-surface text-secondary border border-cardAccent px-4 py-2.5 rounded-xl hover:text-accentGreen transition-all font-black text-sm">
              <FileDown size={16} className="text-accentGreen" /> تصدير
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      {showFilters && (
        <div className="bg-surface p-5 rounded-[24px] border border-cardAccent space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative">
              <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary" />
              <input
                className="w-full pr-9 pl-3 py-2.5 bg-background border border-cardAccent rounded-xl text-sm font-bold text-textPrimary outline-none focus:border-primary"
                placeholder="بحث برقم الطلب أو اسم العميل..."
                value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              />
            </div>
            <DateRangeFilter
              from={dateFrom}
              to={dateTo}
              onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
            />
            <button onClick={resetFilters} className="flex items-center justify-center gap-2 px-3 py-2.5 border border-dashed border-cardAccent rounded-xl text-secondary hover:text-red-400 font-black text-sm transition-all">
              <RotateCcw size={14} /> مسح الفلاتر
            </button>
          </div>
          <div className="flex flex-wrap gap-3 pt-3 border-t border-cardAccent">
            {/* Type */}
            <div className="flex bg-background p-1 rounded-xl border border-cardAccent gap-0.5">
              {[['all', 'الكل'], ['dine-in', 'صالة'], ['takeaway', 'تيك أواي'], ['customer', 'عميل']].map(([v, l]) => (
                <button key={v} onClick={() => setTypeFilter(v)} className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all ${typeFilter === v ? 'bg-primary text-white' : 'text-secondary hover:text-textPrimary'}`}>{l}</button>
              ))}
            </div>
            {/* Payment */}
            <div className="flex bg-background p-1 rounded-xl border border-cardAccent gap-0.5">
              {[['all', 'كل الدفع'], ['cash', 'نقدي'], ['instapay', 'InstaPay'], ['credit', 'آجل']].map(([v, l]) => (
                <button key={v} onClick={() => setPaymentFilter(v)} className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all ${paymentFilter === v ? 'bg-accentBlue text-white' : 'text-secondary hover:text-textPrimary'}`}>{l}</button>
              ))}
            </div>
            {/* Status */}
            <div className="flex bg-background p-1 rounded-xl border border-cardAccent gap-0.5">
              {[['all', 'كل الحالات'], ['completed', 'مكتمل'], ['pending', 'معلق'], ['voided', 'ملغي']].map(([v, l]) => (
                <button key={v} onClick={() => setStatusFilter(v)} className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all ${statusFilter === v ? 'bg-accentGreen text-white' : 'text-secondary hover:text-textPrimary'}`}>{l}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Stats Cards */}
      {!perms.ownShiftOnly && (
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-surface p-5 rounded-[20px] border border-cardAccent">
            <p className="text-secondary text-[10px] font-black uppercase mb-1">إجمالي المبيعات</p>
            <p className="text-2xl font-black text-accentGreen">{totalGross.toLocaleString()} <span className="text-xs opacity-40">{currency}</span></p>
          </div>
          <div className="bg-surface p-5 rounded-[20px] border border-cardAccent">
            <p className="text-secondary text-[10px] font-black uppercase mb-1">الضريبة المضافة</p>
            <p className="text-2xl font-black text-red-400">{totalTax.toLocaleString()} <span className="text-xs opacity-40">{currency}</span></p>
          </div>
          <div className="bg-surface p-5 rounded-[20px] border border-cardAccent">
            <p className="text-secondary text-[10px] font-black uppercase mb-1">صافي الإيرادات</p>
            <p className="text-2xl font-black text-primary">{totalNet.toLocaleString()} <span className="text-xs opacity-40">{currency}</span></p>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-surface rounded-[24px] border border-cardAccent overflow-hidden shadow-lg">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-background/60 border-b border-cardAccent">
              <tr>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest">رقم الطلب</th>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest">المسؤول</th>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest">تفاصيل الطلب</th>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest text-center">نوع الخدمة</th>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest">اسم العميل</th>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest text-left">الإجمالي</th>
                <th className="px-5 py-4 text-[10px] font-black text-secondary uppercase tracking-widest text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cardAccent/50">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-24 text-center">
                    <div className="flex flex-col items-center opacity-25">
                      <Package size={48} className="mb-3" />
                      <p className="font-black text-textPrimary">
                        {userRole === 'cashier' && !activeShift ? 'افتح وردية عشان تشوف فواتيرها' : 'لا توجد فواتير مطابقة'}
                      </p>
                      <button onClick={resetFilters} className="mt-3 text-xs text-primary font-bold hover:underline">مسح الفلاتر</button>
                    </div>
                  </td>
                </tr>
              ) : filteredOrders.map(order => {
                const sc = statusConfig[order.status] || { label: order.status, cls: 'text-secondary bg-cardAccent' };
                const syncState = unsyncedOrdersMap[order.id];
                return (
                  <tr key={order.id} className="hover:bg-background/50 transition-colors group">

                    {/* Order Number */}
                    <td className="px-5 py-4">
                      <div className="space-y-1">
                        <span className="bg-primary/10 text-primary px-2.5 py-1 rounded-lg font-black text-xs">#{getOrderDisplayNumber(order)}</span>
                        {order.previousOrderNumber && (
                          <div className="text-[9px] text-secondary font-bold">
                            السابق: #{order.previousOrderNumber}
                          </div>
                        )}
                        <div className="flex items-center gap-1 text-[9px] text-secondary font-bold">
                          <Calendar size={9} />
                          {new Date(order.createdAt).toLocaleDateString('ar-EG')}
                          {' '}
                          {new Date(order.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black ${sc.cls}`}>
                            {sc.label}
                          </span>
                          {syncState === 'needs_review' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black bg-red-500/15 text-red-400 border border-red-500/30">
                              لم تُرسل
                            </span>
                          )}
                          {syncState === 'pending' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black bg-amber-500/15 text-amber-400 border border-amber-500/30">
                              بانتظار المزامنة
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Employee */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary font-black text-xs shrink-0">
                          {(order.performedBy?.name || 'U').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-black text-textPrimary text-xs">{order.performedBy?.name || 'غير محدد'}</p>
                          <p className="text-[9px] text-secondary font-bold">
                            {order.performedBy?.role ? (['admin', 'manager'].includes(order.performedBy.role) ? 'مدير' : 'كاشير') : ''}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Order Items Detail */}
                    <td className="px-5 py-4 max-w-[220px]">
                      <div className="space-y-0.5">
                        {order.items.slice(0, 3).map((item, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <span className="w-4 h-4 bg-cardAccent rounded text-[9px] font-black text-secondary flex items-center justify-center shrink-0">×{item.quantity}</span>
                            <span className="text-[10px] font-bold text-textPrimary truncate">{item.nameAr || item.nameEn}</span>
                            {item.selectedVariant && <span className="text-[8px] text-accentBlue font-bold">({item.selectedVariant.nameAr})</span>}
                          </div>
                        ))}
                        {order.items.length > 3 && (
                          <p className="text-[9px] text-secondary font-bold">+{order.items.length - 3} صنف آخر</p>
                        )}
                      </div>
                    </td>

                    {/* Service Type */}
                    <td className="px-5 py-4 text-center">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[10px] font-black ${order.type === 'takeaway' ? 'bg-primary/10 text-primary border-primary/20' : 'bg-accentBlue/10 text-accentBlue border-accentBlue/20'}`}>
                        {order.type === 'takeaway' ? <ShoppingBag size={10} /> : <User size={10} />}
                        {orderTypeLabel(order)}
                      </span>
                    </td>

                    {/* Customer Name */}
                    <td className="px-5 py-4">
                      {order.customerName ? (
                        <div className="flex items-center gap-1.5">
                          <User size={11} className="text-accentBlue shrink-0" />
                          <span className="text-xs font-black text-textPrimary">{order.customerName}</span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-secondary font-bold">—</span>
                      )}
                    </td>

                    {/* Total */}
                    <td className="px-5 py-4 text-left">
                      <div>
                        <p className="text-base font-black text-textPrimary">{order.total.toFixed(2)} <span className="text-[9px] opacity-40">{currency}</span></p>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[9px] font-black mt-1 ${paymentColor(order.paymentMethod)}`}>
                          {paymentIcon(order.paymentMethod)}
                          {paymentLabel(order.paymentMethod)}
                        </span>
                      </div>
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setViewOrder(order)}
                          title="عرض الفاتورة"
                          className="p-2 bg-background border border-cardAccent text-secondary hover:text-primary hover:border-primary/30 rounded-xl transition-all"
                        >
                          <Eye size={15} />
                        </button>
                        {perms.can('sales_invoices', 'update') && isOn('cap:sales.payment_change') && order.status === 'completed' && (
                          <button
                            onClick={() => {
                              setPmTarget(order);
                              setPmNext(order.paymentMethod || 'cash');
                              setPmCustomerId(order.customerId || '');
                            }}
                            title="تغيير طريقة الدفع"
                            className="p-2 bg-background border border-cardAccent text-secondary hover:text-primary hover:border-primary/30 rounded-xl transition-all"
                          >
                            <CreditCard size={15} />
                          </button>
                        )}
                        {perms.can('sales_invoices', 'void') && (isOn('cap:sales.void') || isOn('cap:sales.delete')) && order.status !== 'voided' && (
                          <button
                            onClick={() => handleDeleteOrder(order)}
                            title="إلغاء فاتورة"
                            className="p-2 bg-background border border-cardAccent text-secondary hover:text-red-500 hover:border-red-500/30 rounded-xl transition-all"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                        {perms.can('sales_invoices', 'print') && (
                          <button
                            onClick={() => handlePrint(order, 'thermal')}
                            title="عرض PDF"
                            aria-label="عرض PDF"
                            className="p-2 bg-background border border-cardAccent text-secondary hover:text-accentGreen hover:border-accentGreen/30 rounded-xl transition-all"
                          >
                            <FileText size={15} />
                          </button>
                        )}
                      </div>
                    </td>

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* View Order Modal */}
      {viewOrder && (
        <Modal isOpen={!!viewOrder} onClose={() => setViewOrder(null)}>
          <Modal.Header
            title={`فاتورة #${getOrderDisplayNumber(viewOrder)}`}
            subtitle={`${new Date(viewOrder.createdAt).toLocaleString('ar-EG')} · ${paymentLabel(viewOrder.paymentMethod)}`}
          />
          <Modal.Body>
            <div className="space-y-4">
              {/* Items */}
              <div className="bg-background rounded-2xl border border-cardAccent p-4 space-y-2">
                <h4 className="text-[10px] font-black text-secondary uppercase mb-3">تفاصيل الطلب</h4>
                {viewOrder.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between items-start">
                    <div>
                      <p className="font-black text-sm text-textPrimary">{item.nameAr || item.nameEn}</p>
                      {item.selectedVariant && <p className="text-[10px] text-accentBlue font-bold">{item.selectedVariant.nameAr}</p>}
                      {item.selectedAddons?.length > 0 && <p className="text-[10px] text-secondary font-bold">{item.selectedAddons.map(a => a.nameAr).join(', ')}</p>}
                      {item.notes && <p className="text-[9px] text-orange-400 italic">ملاحظة: {item.notes}</p>}
                    </div>
                    <div className="text-left shrink-0 mr-2">
                      <p className="font-black text-sm text-textPrimary">{(item.totalItemPrice * item.quantity).toFixed(2)} {currency}</p>
                      <p className="text-[10px] text-secondary">×{item.quantity} × {item.totalItemPrice.toFixed(2)}</p>
                    </div>
                  </div>
                ))}
              </div>
              {/* Totals */}
              <div className="bg-background rounded-2xl border border-cardAccent p-4 space-y-2">
                <div className="flex justify-between text-xs text-secondary font-bold"><span>المجموع الجزئي</span><span>{viewOrder.subtotal.toFixed(2)} {currency}</span></div>
                {viewOrder.tax > 0 && <div className="flex justify-between text-xs text-secondary font-bold"><span>ضريبة القيمة المضافة</span><span>{viewOrder.tax.toFixed(2)} {currency}</span></div>}
                <div className="flex justify-between font-black text-textPrimary border-t border-cardAccent pt-2"><span>الإجمالي</span><span className="text-primary">{viewOrder.total.toFixed(2)} {currency}</span></div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-cardAccent/50">
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-[9px] text-secondary font-black uppercase mb-1">إجمالي الفاتورة</p>
                    <p className="font-black text-xs text-textPrimary">{viewOrder.total.toFixed(2)} {currency}</p>
                  </div>
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-[9px] text-secondary font-black uppercase mb-1">المبلغ المستلم</p>
                    <p className="font-black text-xs text-accentGreen">{(viewOrder.amountReceived ?? viewOrder.total).toFixed(2)} {currency}</p>
                  </div>
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-[9px] text-secondary font-black uppercase mb-1">المبلغ المتبقي</p>
                    <p className="font-black text-xs text-orange-400">{Math.max(0, viewOrder.total - (viewOrder.amountReceived ?? viewOrder.total)).toFixed(2)} {currency}</p>
                  </div>
                </div>
                <div className="flex justify-between text-xs text-secondary font-bold"><span>طريقة الدفع</span><span>{paymentLabel(viewOrder.paymentMethod)}</span></div>
              </div>
              {/* Meta */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-background rounded-xl border border-cardAccent p-3">
                  <p className="text-[9px] text-secondary font-black uppercase mb-1">المسؤول</p>
                  <p className="font-black text-xs text-textPrimary">{viewOrder.performedBy?.name || '—'}</p>
                </div>
                <div className="bg-background rounded-xl border border-cardAccent p-3">
                  <p className="text-[9px] text-secondary font-black uppercase mb-1">اسم العميل</p>
                  <p className="font-black text-xs text-textPrimary">{viewOrder.customerName || '—'}</p>
                </div>
              </div>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="outline" onClick={() => setViewOrder(null)}>إغلاق</Button>
              <Button variant="outline" onClick={() => handlePrint(viewOrder, 'a4')} className="gap-1 border-accentBlue text-accentBlue hover:bg-accentBlue hover:text-white">
                <FileText size={14} /> فاتورة PDF
              </Button>
              <Button onClick={() => handlePrint(viewOrder, 'thermal')} className="gap-1">
                <FileText size={14} /> إيصال PDF
              </Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {showEditsModal && (
        <Modal isOpen={showEditsModal} onClose={() => setShowEditsModal(false)}>
          <Modal.Header title="سجل تعديلات الفواتير" subtitle={userRole === 'cashier' ? 'تعديلاتك فقط' : 'كل التعديلات'} />
          <Modal.Body>
            {visibleInvoiceEditLogs.length === 0 ? (
              <p className="text-secondary text-sm font-bold">لا توجد تعديلات مسجلة</p>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {visibleInvoiceEditLogs.map(log => (
                  <div key={log.id} className="bg-background border border-cardAccent rounded-xl p-3">
                    <div className="flex items-center justify-between mb-1">
                      <p className="font-black text-textPrimary text-sm">فاتورة #{log.orderId}</p>
                      <p className="text-[10px] text-secondary font-bold">{new Date(log.editedAt).toLocaleString('ar-EG')}</p>
                    </div>
                    <p className="text-[11px] text-secondary font-bold mb-1">بواسطة: {log.editedBy} ({['admin', 'manager'].includes(log.editedByRole) ? 'مدير' : 'كاشير'})</p>
                    <p className="text-xs text-textPrimary font-bold">{log.changesSummary}</p>
                  </div>
                ))}
              </div>
            )}
          </Modal.Body>
          <Modal.Footer>
            <Button fullWidth onClick={() => setShowEditsModal(false)}>إغلاق</Button>
          </Modal.Footer>
        </Modal>
      )}

      {voidTarget && (
        <Modal isOpen={!!voidTarget} onClose={() => setVoidTarget(null)}>
          <Modal.Header title={`إلغاء فاتورة #${getOrderDisplayNumber(voidTarget)}`} subtitle="سيتم عكس القيود المالية تلقائيًا" />
          <Modal.Body>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-black text-secondary block mb-1">سبب الإلغاء (إجباري)</label>
                <Input
                  value={voidReason}
                  onChange={e => setVoidReason(e.target.value)}
                  placeholder="اكتب سبب الإلغاء..."
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-bold text-textPrimary cursor-pointer">
                <input
                  type="checkbox"
                  checked={voidRestock}
                  onChange={e => setVoidRestock(e.target.checked)}
                  className="rounded"
                />
                <span>إرجاع كميات الخامات للمخزون (Restock)</span>
              </label>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setVoidTarget(null)}>تراجع</Button>
              <Button variant="danger" disabled={actionBusy || !voidReason.trim()} onClick={handleConfirmVoid}>تأكيد الإلغاء</Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {pmTarget && (
        <Modal isOpen={!!pmTarget} onClose={() => setPmTarget(null)}>
          <Modal.Header title={`تغيير طريقة الدفع #${getOrderDisplayNumber(pmTarget)}`} />
          <Modal.Body>
            <div className="space-y-4">
              <SelectField value={pmNext} onChange={(v: string) => setPmNext(v as 'cash' | 'instapay' | 'credit')} className="w-full">
                <option value="cash">نقدي</option>
                <option value="instapay">InstaPay</option>
                <option value="credit">آجل</option>
              </SelectField>
              {pmNext === 'credit' && (
                <SelectField value={pmCustomerId} onChange={(v: string) => setPmCustomerId(v)} className="w-full">
                  <option value="">اختر العميل</option>
                  {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </SelectField>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setPmTarget(null)}>إلغاء</Button>
              <Button disabled={actionBusy} onClick={handleConfirmPmChange}>حفظ</Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {/* Hidden print container */}
      <div className="hidden print:block fixed inset-0 bg-white z-[9999]">
        {viewOrder && <ReceiptTemplate order={viewOrder} settings={settings} currency={currency} language={language} t={t} />}
      </div>
    </div>
  );
};

export default Sales;
