
import React, { useState, useEffect, useMemo } from 'react';
import { orderTypeLabel, paymentMethodLabel } from '../utils/orderType';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { usePermissions } from '../security/usePermissions';
import { api } from '../services/api';
import { computeSalesMetrics, isOperatingTreasuryExpense } from '../core/metrics.mjs';
import {
  FileText, TrendingDown, DollarSign, Truck, Landmark,
  Users, ArrowRightLeft, Wallet, Package,
  XCircle, Download, Eye, TrendingUp, BarChart3,
  ChevronLeft, ChevronRight, Zap
} from 'lucide-react';
import { Order, Purchase, TreasuryTransaction } from '../types';
import { printTable } from '../utils/printService';
import { exportExcel, type ExcelColumn, type ExcelValue, type SummaryLine } from '../utils/excel';
import { getOrderDisplayNumber } from '../services/deviceIdentity';
import { DateRangeFilter } from '../components/ui/filters/DateRangeFilter';
import { DATE_PRESETS, isInRange, toDateKey, todayKey } from '../utils/dateRange';
import { isCountedSale } from '../core/salePayload.mjs';

/** Sales by business day; orders from before it was recorded count on the day they were made. */
const salesInRange = (orders: Order[], range: { start: string; end: string }) =>
  orders.filter(o => isCountedSale(o) && isInRange(o.businessDate || o.createdAt, { from: range.start, to: range.end }));

const Reports: React.FC = () => {
  const { orders, purchases, treasury, inventory, settings } = useData();
  const { t, language } = useLanguage();
  const perms = usePermissions();

  // Default: from the 1st of this month to today, using local calendar dates.
  const [dateRange, setDateRange] = useState(() => {
    const r = DATE_PRESETS.find((p) => p.id === 'month')!.range();
    return { start: r.from, end: r.to };
  });

  const [selectedReport, setSelectedReport] = useState<string | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [serverData, setServerData] = useState<{
    profit?: any;
    items?: any[];
    hours?: any[];
    cashiers?: any[];
    shifts?: any[];
  }>({});

  useEffect(() => {
    let active = true;
    const from = dateRange.start || '';
    const to = dateRange.end || '';
    if (!from || !to) return;
    Promise.all([
      api.reports.profit(from, to).catch(() => null),
      api.reports.items(from, to).catch(() => []),
      api.reports.hours(from, to).catch(() => []),
      api.reports.cashiers(from, to).catch(() => []),
      api.reports.shifts(from, to).catch(() => []),
    ]).then(([profit, items, hours, cashiers, shifts]) => {
      if (active) setServerData({ profit, items, hours, cashiers, shifts });
    });
    return () => { active = false; };
  }, [dateRange.start, dateRange.end]);

  const currency = language === 'ar' ? settings.currencyAr : settings.currencyEn;

  const filterByDate = (items: any[], dateField: string = 'createdAt') => {
    return items.filter(item => isInRange(item[dateField], { from: dateRange.start, to: dateRange.end }));
  };

  const reportTypes = [
    { id: 'sales', name: t('totalSales'), icon: FileText, color: 'text-primary', bg: 'bg-primary/10', desc: 'تقرير مفصل لعمليات البيع والتحصيل.' },
    { id: 'profit_loss', name: t('profitAndLoss'), icon: DollarSign, color: 'text-purple-500', bg: 'bg-purple-500/10', desc: 'صافي المبيعات − تكلفة المباع − المصروفات (بدون المشتريات).' },
    { id: 'top_items', name: language === 'ar' ? 'الأصناف الأكثر ربحاً' : 'Most Profitable Items', icon: TrendingUp, color: 'text-emerald-500', bg: 'bg-emerald-500/10', desc: 'مبيعات وتكلفة وصافي ربح كل صنف.' },
    { id: 'hourly', name: language === 'ar' ? 'المبيعات بالساعة' : 'Hourly Sales', icon: BarChart3, color: 'text-amber-500', bg: 'bg-amber-500/10', desc: 'توزيع المبيعات والطلبات حسب ساعات اليوم بتوقيت القاهرة.' },
    { id: 'cashiers', name: language === 'ar' ? 'أداء الكاشير' : 'Cashier Performance', icon: Users, color: 'text-sky-500', bg: 'bg-sky-500/10', desc: 'مبيعات وخصومات وإلغاءات كل كاشير.' },
    { id: 'shifts_report', name: language === 'ar' ? 'فروقات الورديات' : 'Shift Variances', icon: Wallet, color: 'text-indigo-500', bg: 'bg-indigo-500/10', desc: 'المتوقع والفعلي والفرق لكل وردية.' },
    { id: 'purchases', name: t('purchasesReport'), icon: Truck, color: 'text-accentBlue', bg: 'bg-accentBlue/10', desc: 'تتبع المشتريات من الموردين وتكاليف التوريد.' },
    { id: 'treasury', name: t('treasuryReport'), icon: Landmark, color: 'text-accentGreen', bg: 'bg-accentGreen/10', desc: 'سجل حركات الخزينة الواردة والصادرة.' },
    { id: 'inventory', name: t('inventory'), icon: Package, color: 'text-orange-400', bg: 'bg-orange-400/10', desc: 'جرد المخزون الحالي وقيمته المالية.' },
    { id: 'expenses', name: t('expensesReport'), icon: TrendingDown, color: 'text-red-500', bg: 'bg-red-500/10', desc: 'تحليل المصروفات الإدارية والتشغيلية.' },
  ];

  const handleOpenReport = (id: string) => {
    setSelectedReport(id);
    setIsViewOpen(true);
  };

  /** One definition per report, used for both its PDF and its Excel file. */
  const buildReport = (id: string): { columns: ExcelColumn[]; rows: ExcelValue[][]; summary: SummaryLine[] } => {
    // The same rows as on screen.
    const sales = salesInRange(orders, dateRange);
    const cash: TreasuryTransaction[] = filterByDate(treasury.filter(tx => !tx.isLegacy), 'date');
    const name = (r: any) => (language === 'ar' ? r.nameAr : r.nameEn || r.nameAr);
    const list = (rows: any) => (Array.isArray(rows) ? rows : []);
    const sum = (rows: any[], pick: (row: any) => unknown) => rows.reduce((s, row) => s + Number(pick(row) || 0), 0);

    switch (id) {
      case 'sales':
        return {
          columns: [{ header: 'رقم الطلب', width: 16 }, { header: 'التاريخ', width: 14 }, { header: 'النوع', width: 20 }, { header: 'الدفع', width: 14 }, { header: 'الإجمالي', width: 16, kind: 'money' }],
          rows: sales.map(o => [getOrderDisplayNumber(o), toDateKey(o.createdAt), orderTypeLabel(o), paymentMethodLabel(o.paymentMethod), o.total]),
          summary: [{ label: 'عدد الطلبات', value: sales.length }, { label: 'إجمالي المبيعات', value: sum(sales, o => o.total), money: true, grand: true }],
        };
      case 'profit_loss': {
        const m: any = serverData.profit || computeSalesMetrics(sales, cash);
        const net = Number(m.profit ?? (Number(m.netSales || 0) - Number(m.cogs || 0) - Number(m.expenses || 0)));
        return {
          columns: [{ header: 'البند', width: 40 }, { header: 'المبلغ', width: 20, kind: 'money' }],
          rows: [['صافي المبيعات', Number(m.netSales || 0)], ['تكلفة البضاعة المباعة', -Number(m.cogs || 0)], ['المصروفات التشغيلية', -Number(m.expenses || 0)]],
          summary: [{ label: net >= 0 ? 'صافي الربح' : 'صافي الخسارة', value: Math.abs(net), money: true, grand: true }],
        };
      }
      case 'top_items': {
        const rows = list(serverData.items);
        return {
          columns: [{ header: 'الصنف', width: 30 }, { header: 'الكمية', width: 12, kind: 'number' }, { header: 'المبيعات', width: 16, kind: 'money' }, { header: 'التكلفة', width: 16, kind: 'money' }, { header: 'الربح', width: 16, kind: 'money' }],
          rows: rows.map(r => [name(r), Number(r.quantity || 0), Number(r.revenue || 0), Number(r.cost || 0), Number(r.profit || 0)]),
          summary: [{ label: 'إجمالي المبيعات', value: sum(rows, r => r.revenue), money: true }, { label: 'إجمالي الربح', value: sum(rows, r => r.profit), money: true, grand: true }],
        };
      }
      case 'hourly': {
        const rows = list(serverData.hours).filter(h => h.orderCount > 0 || h.netSales > 0);
        return {
          columns: [{ header: 'الساعة', width: 14 }, { header: 'عدد الطلبات', width: 16, kind: 'number' }, { header: 'صافي المبيعات', width: 18, kind: 'money' }],
          rows: rows.map(h => [`${String(h.hour).padStart(2, '0')}:00`, Number(h.orderCount || 0), Number(h.netSales || 0)]),
          summary: [{ label: 'عدد الطلبات', value: sum(rows, h => h.orderCount) }, { label: 'صافي المبيعات', value: sum(rows, h => h.netSales), money: true, grand: true }],
        };
      }
      case 'cashiers': {
        const rows = list(serverData.cashiers);
        return {
          columns: [{ header: 'الكاشير', width: 24 }, { header: 'الفواتير', width: 12, kind: 'number' }, { header: 'الخصومات', width: 16, kind: 'money' }, { header: 'عدد الإلغاءات', width: 14, kind: 'number' }, { header: 'قيمة الإلغاءات', width: 16, kind: 'money' }, { header: 'صافي المبيعات', width: 18, kind: 'money' }],
          rows: rows.map(c => [c.name, Number(c.orderCount || 0), Number(c.discounts || 0), Number(c.voidCount || 0), Number(c.voidAmount || 0), Number(c.netSales || 0)]),
          summary: [{ label: 'صافي المبيعات', value: sum(rows, c => c.netSales), money: true, grand: true }],
        };
      }
      case 'shifts_report': {
        const rows = list(serverData.shifts);
        const known = (n: unknown) => (n === null || n === undefined ? '' : Number(n));
        return {
          columns: [{ header: 'المستخدم', width: 24 }, { header: 'الحالة', width: 12 }, { header: 'صافي المبيعات', width: 18, kind: 'money' }, { header: 'المتوقع', width: 16, kind: 'money' }, { header: 'الفعلي', width: 16, kind: 'money' }, { header: 'الفرق', width: 16, kind: 'money' }],
          rows: rows.map(s => [s.userName, s.status === 'open' ? 'مفتوحة' : 'مغلقة', Number(s.netSales || 0), known(s.expectedBalance), known(s.endBalance), known(s.variance)]),
          summary: [{ label: 'عدد الورديات', value: rows.length }, { label: 'مجموع الفروقات', value: sum(rows, s => s.variance), money: true, grand: true }],
        };
      }
      case 'purchases': {
        const rows: Purchase[] = filterByDate(purchases.filter(p => p.status !== 'voided'), 'date');
        return {
          columns: [{ header: 'التاريخ', width: 14 }, { header: 'المورد', width: 26 }, { header: 'رقم الفاتورة', width: 18 }, { header: 'القيمة', width: 16, kind: 'money' }],
          rows: rows.map(p => [toDateKey(p.date), p.supplierName, p.invoiceNumber, p.totalAmount]),
          summary: [{ label: 'عدد الفواتير', value: rows.length }, { label: 'إجمالي المشتريات', value: sum(rows, p => p.totalAmount), money: true, grand: true }],
        };
      }
      case 'treasury': {
        const income = sum(cash.filter(tx => tx.type === 'income'), tx => tx.amount);
        const expense = sum(cash.filter(tx => tx.type === 'expense'), tx => tx.amount);
        return {
          columns: [{ header: 'التاريخ', width: 14 }, { header: 'النوع', width: 12 }, { header: 'البيان', width: 44 }, { header: 'المبلغ', width: 16, kind: 'money' }],
          rows: cash.map(tx => [toDateKey(tx.date), tx.type === 'income' ? 'إيداع' : 'صرف', tx.description, tx.amount]),
          summary: [{ label: 'إجمالي المقبوضات', value: income, money: true }, { label: 'إجمالي المدفوعات', value: expense, money: true }, { label: 'صافي حركة الصندوق', value: income - expense, money: true, grand: true }],
        };
      }
      case 'inventory': {
        const rows = inventory.map(item => {
          const qty = Object.values(item.warehouseQuantities).reduce((a, b) => a + b, 0);
          return [name(item), qty, item.unit, item.costPerUnit, qty * item.costPerUnit];
        });
        return {
          columns: [{ header: 'الصنف', width: 28 }, { header: 'الكمية', width: 14, kind: 'number' }, { header: 'الوحدة', width: 12 }, { header: 'تكلفة الوحدة', width: 16, kind: 'money' }, { header: 'القيمة', width: 16, kind: 'money' }],
          rows,
          summary: [{ label: 'عدد الأصناف', value: rows.length }, { label: 'إجمالي قيمة المخزون', value: sum(rows, r => r[4]), money: true, grand: true }],
        };
      }
      case 'expenses': {
        const rows = cash.filter(isOperatingTreasuryExpense);
        return {
          columns: [{ header: 'التاريخ', width: 14 }, { header: 'البيان', width: 44 }, { header: 'المبلغ', width: 16, kind: 'money' }],
          rows: rows.map(e => [toDateKey(e.date), e.description, e.amount]),
          summary: [{ label: 'إجمالي المصروفات', value: sum(rows, e => e.amount), money: true, grand: true }],
        };
      }
      default:
        return { columns: [], rows: [], summary: [] };
    }
  };

  const outputReport = (as: 'pdf' | 'excel') => {
    if (!selectedReport) return;
    const title = reportTypes.find(r => r.id === selectedReport)?.name || 'تقرير';
    const subtitle = selectedReport === 'inventory' ? todayKey() : `من ${dateRange.start} إلى ${dateRange.end}`;
    const report = buildReport(selectedReport);
    if (as === 'pdf') printTable({ ...report, title, subtitle, settings, currency });
    else void exportExcel({ ...report, fileName: `${title} - ${subtitle}`, sheet: title.slice(0, 31), title: `${settings.restaurantNameAr} - ${title}`, subtitle });
  };

  return (
    <div className="space-y-10 pb-12 font-cairo no-print animate-in fade-in duration-700">
      {/* Modern Filter Header */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-8 bg-surface/40 p-6 md:p-8 rounded-[40px] border border-cardAccent backdrop-blur-md shadow-2xl relative overflow-hidden">
        <div className="relative z-10">
          <h2 className="text-4xl font-black text-textPrimary tracking-tight">{t('reports')}</h2>
          <p className="text-secondary text-sm mt-2 font-bold flex items-center gap-2">
            <Zap size={14} className="text-primary" /> تحليلات ذكية لأداء منشأتك المالية
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-6 w-full xl:w-auto relative z-10">
          <DateRangeFilter
            label="الفترة"
            from={dateRange.start}
            to={dateRange.end}
            onChange={(from, to) => setDateRange({ start: from, end: to })}
          />
        </div>
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-[100px] -mr-32 -mt-32" />
      </div>

      {/* Reports Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {reportTypes.map(report => (
          <div
            key={report.id}
            onClick={() => handleOpenReport(report.id)}
            className="bg-surface p-10 rounded-[44px] border border-cardAccent hover:border-primary/40 transition-all group cursor-pointer relative overflow-hidden active:scale-95 shadow-xl hover:shadow-primary/5"
          >
            <div className={`w-20 h-20 rounded-3xl ${report.bg} ${report.color} flex items-center justify-center mb-8 group-hover:scale-110 group-hover:rotate-3 transition-all duration-500 shadow-lg`}>
              <report.icon size={36} />
            </div>
            <h3 className="text-2xl font-black text-textPrimary mb-3">{report.name}</h3>
            <p className="text-sm text-secondary font-bold leading-relaxed mb-8 opacity-80">{report.desc}</p>

            <div className="flex items-center justify-between pt-6 border-t border-cardAccent">
              <div className="flex items-center gap-3 text-primary text-xs font-black uppercase tracking-widest">
                فتح التقرير <ArrowRightLeft size={16} className="rotate-180 group-hover:translate-x-1 transition-transform" />
              </div>
              <div className="p-3 bg-background rounded-2xl border border-cardAccent text-secondary opacity-40 group-hover:opacity-100 group-hover:text-primary transition-all">
                <Eye size={18} />
              </div>
            </div>

            <div className={`absolute -bottom-10 -right-10 w-40 h-40 rounded-full opacity-[0.03] blur-3xl ${report.color.replace('text', 'bg')} group-hover:opacity-[0.08] transition-opacity`} />
          </div>
        ))}
      </div>

      {/* Report Modal Viewer */}
      {isViewOpen && selectedReport && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/90 backdrop-blur-2xl p-4 md:p-10">
          <div className="bg-surface w-full max-w-7xl h-full max-h-[92vh] rounded-[50px] border border-cardAccent shadow-[0_0_100px_rgba(0,0,0,0.5)] overflow-hidden flex flex-col animate-in zoom-in fade-in duration-500">
            {/* Modal Header */}
            <div className="p-10 border-b border-cardAccent flex flex-col md:flex-row justify-between items-center gap-6 bg-background/30 backdrop-blur-md">
              <div className="flex items-center gap-6">
                <div className="p-5 bg-primary/10 text-primary rounded-[24px] shadow-inner">
                  {reportTypes.find(r => r.id === selectedReport)?.icon && React.createElement(reportTypes.find(r => r.id === selectedReport)!.icon, { size: 32 })}
                </div>
                <div>
                  <h3 className="text-3xl font-black text-textPrimary">{reportTypes.find(r => r.id === selectedReport)?.name}</h3>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-xs text-secondary font-bold">تحليل الفترة من</span>
                    <span className="px-3 py-1 bg-background border border-cardAccent rounded-lg text-xs font-black text-textPrimary">{dateRange.start}</span>
                    <span className="text-xs text-secondary font-bold">إلى</span>
                    <span className="px-3 py-1 bg-background border border-cardAccent rounded-lg text-xs font-black text-textPrimary">{dateRange.end}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4">
                {perms.can('reports', 'print') && (
                  <button onClick={() => outputReport('pdf')} className="flex items-center gap-3 bg-surface text-textPrimary border border-cardAccent px-8 py-4 rounded-2xl font-black text-sm hover:bg-background/60 active:scale-95 transition-all"><FileText size={18} /> {language === 'ar' ? 'عرض PDF' : 'View PDF'}</button>
                )}
                {perms.can('reports', 'export') && (
                  <button
                    onClick={() => outputReport('excel')}
                    className="flex items-center gap-3 bg-primary text-background px-8 py-4 rounded-2xl font-black text-sm glow-primary active:scale-95 transition-all"
                  >
                    <Download size={18} /> Excel
                  </button>
                )}
                <button onClick={() => setIsViewOpen(false)} className="p-4 bg-red-500/10 text-red-500 rounded-2xl hover:bg-red-500 hover:text-white transition-all shadow-lg active:rotate-90"><XCircle size={24} /></button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="flex-1 overflow-y-auto p-10 custom-scrollbar bg-background/20">
              <ReportContent
                type={selectedReport}
                orders={orders}
                purchases={purchases}
                treasury={treasury}
                inventory={inventory}
                filterByDate={filterByDate} dateRange={dateRange}
                currency={currency}
                language={language}
                serverData={serverData}
              />
            </div>
          </div>
        </div>
      )}

      {/* Hidden Print Area */}
      <div className="hidden print:block bg-white text-black p-12">
        <div className="text-center mb-10 border-b-2 border-black pb-8">
          <h1 className="text-4xl font-black mb-2">{settings.restaurantNameAr}</h1>
          <h2 className="text-2xl font-bold text-gray-700">{reportTypes.find(r => r.id === selectedReport)?.name}</h2>
          <p className="text-lg mt-2">نطاق التقرير: من {dateRange.start} إلى {dateRange.end}</p>
        </div>
        {selectedReport && (
          <ReportContent
            type={selectedReport}
            orders={orders}
            purchases={purchases}
            treasury={treasury}
            inventory={inventory}
            filterByDate={filterByDate} dateRange={dateRange}
            currency={currency}
            language={language}
            serverData={serverData}
            isPrint={true}
          />
        )}
      </div>
    </div>
  );
};

// مكون عرض محتوى التقرير
const ReportContent = ({ type, orders, purchases, treasury, inventory, filterByDate, dateRange, currency, language, serverData = {}, isPrint = false }: any) => {
  const filteredOrders = salesInRange(orders, dateRange);
  const filteredPurchases = filterByDate(purchases.filter((p: Purchase) => p.status !== 'voided'), 'date');
  const filteredTreasury = filterByDate(treasury.filter((t: TreasuryTransaction) => !t.isLegacy), 'date');

  if (type === 'sales') {
    const totalSales = filteredOrders.reduce((s: number, o: any) => s + o.total, 0);
    const totalQty = filteredOrders.reduce((s: number, o: any) => s + o.items.reduce((iq: number, i: any) => iq + i.quantity, 0), 0);

    return (
      <div className="space-y-12">
        {!isPrint && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            <SummaryCard title="إجمالي المبيعات" value={totalSales} currency={currency} color="text-primary" />
            <SummaryCard title="عدد الطلبات" value={filteredOrders.length} currency="" color="text-accentBlue" />
            <SummaryCard title="كمية الأصناف المباعة" value={totalQty} currency="" color="text-accentGreen" />
            <SummaryCard title="متوسط الفاتورة" value={filteredOrders.length ? (totalSales / filteredOrders.length).toFixed(2) : 0} currency={currency} color="text-purple-500" />
          </div>
        )}
        <div className={`rounded-[32px] overflow-hidden border ${isPrint ? 'border-black' : 'border-cardAccent bg-surface/20'}`}>
          <table className={`w-full text-sm text-right border-collapse ${isPrint ? 'text-black' : 'text-textPrimary'}`}>
            <thead className={isPrint ? 'border-b-2 border-black bg-gray-100' : 'bg-background/50 border-b border-cardAccent'}>
              <tr>
                <th className="px-6 py-5">رقم الطلب</th>
                <th className="px-6 py-5 text-center">التاريخ</th>
                <th className="px-6 py-5 text-center">النوع</th>
                <th className="px-6 py-5 text-center">الدفع</th>
                <th className="px-6 py-5 text-left">الإجمالي</th>
              </tr>
            </thead>
            <tbody className={isPrint ? '' : 'divide-y divide-cardAccent'}>
              {filteredOrders.map((o: any) => (
                <tr key={o.id} className={isPrint ? 'border-b border-gray-200' : 'hover:bg-background/60 transition-colors'}>
                  <td className="px-6 py-5 font-bold">#{getOrderDisplayNumber(o)}</td>
                  <td className="px-6 py-5 text-center text-xs opacity-70">{new Date(o.createdAt).toLocaleString()}</td>
                  <td className="px-6 py-5 text-center text-xs font-black">{o.type}</td>
                  <td className="px-6 py-5 text-center text-xs">{o.paymentMethod}</td>
                  <td className="px-6 py-5 text-left font-black text-primary">{o.total.toLocaleString()} {currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (type === 'purchases') {
    const totalPurchases = filteredPurchases.reduce((s: number, p: any) => s + p.totalAmount, 0);
    return (
      <div className="space-y-12">
        {!isPrint && <SummaryCard title="إجمالي المشتريات" value={totalPurchases} currency={currency} color="text-accentBlue" />}
        <div className={`rounded-[32px] overflow-hidden border ${isPrint ? 'border-black' : 'border-cardAccent bg-surface/20'}`}>
          <table className="w-full text-sm text-right">
            <thead className={isPrint ? 'border-b-2 border-black bg-gray-100' : 'bg-background/50 border-b border-cardAccent'}>
              <tr>
                <th className="px-6 py-5">تاريخ الفاتورة</th>
                <th className="px-6 py-5 text-center">المورد</th>
                <th className="px-6 py-5 text-center">رقم المرجع</th>
                <th className="px-6 py-5 text-left">القيمة</th>
              </tr>
            </thead>
            <tbody className={isPrint ? '' : 'divide-y divide-cardAccent'}>
              {filteredPurchases.map((p: any) => (
                <tr key={p.id} className={isPrint ? 'border-b' : 'hover:bg-background/60 transition-colors'}>
                  <td className="px-6 py-5">{p.date}</td>
                  <td className="px-6 py-5 text-center font-bold text-accentBlue">{p.supplierName}</td>
                  <td className="px-6 py-5 text-center opacity-60">#{p.invoiceNumber}</td>
                  <td className="px-6 py-5 text-left font-black text-red-400">{p.totalAmount.toLocaleString()} {currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (type === 'treasury') {
    const income = filteredTreasury.filter((t: any) => t.type === 'income').reduce((s: number, t: any) => s + t.amount, 0);
    const expense = filteredTreasury.filter((t: any) => t.type === 'expense').reduce((s: number, t: any) => s + t.amount, 0);
    return (
      <div className="space-y-12">
        {!isPrint && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <SummaryCard title="إجمالي المقبوضات" value={income} currency={currency} color="text-accentGreen" />
            <SummaryCard title="إجمالي المدفوعات" value={expense} currency={currency} color="text-red-500" />
            <SummaryCard title="صافي حركة الصندوق" value={income - expense} currency={currency} color="text-primary" />
          </div>
        )}
        <div className={`rounded-[32px] overflow-hidden border ${isPrint ? 'border-black' : 'border-cardAccent bg-surface/20'}`}>
          <table className="w-full text-sm text-right">
            <thead className={isPrint ? 'border-b-2 border-black bg-gray-100' : 'bg-background/50 border-b border-cardAccent'}>
              <tr>
                <th className="px-6 py-5">التاريخ</th>
                <th className="px-6 py-5 text-center">النوع</th>
                <th className="px-6 py-5">البيان</th>
                <th className="px-6 py-5 text-left">المبلغ</th>
              </tr>
            </thead>
            <tbody className={isPrint ? '' : 'divide-y divide-cardAccent'}>
              {filteredTreasury.map((t: any) => (
                <tr key={t.id} className={isPrint ? 'border-b' : 'hover:bg-background/60 transition-colors'}>
                  <td className="px-6 py-5 text-xs opacity-60">{new Date(t.date).toLocaleDateString()}</td>
                  <td className={`px-6 py-5 text-center font-black ${t.type === 'income' ? 'text-accentGreen' : 'text-red-500'}`}>
                    <span className={`px-3 py-1 rounded-lg text-[10px] ${t.type === 'income' ? 'bg-accentGreen/10' : 'bg-red-500/10'}`}>
                      {t.type === 'income' ? 'إيداع' : 'صرف'}
                    </span>
                  </td>
                  <td className="px-6 py-5 text-xs font-bold">{t.description}</td>
                  <td className={`px-6 py-5 text-left font-black ${t.type === 'income' ? 'text-accentGreen' : 'text-red-500'}`}>{t.amount.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (type === 'profit_loss') {
    const m = serverData.profit || computeSalesMetrics(filteredOrders, filteredTreasury);
    const sales = Number(m.netSales || 0);
    const cogs = Number(m.cogs || 0);
    const generalExpenses = Number(m.expenses || 0);
    const netProfit = Number(m.profit ?? (sales - cogs - generalExpenses));

    return (
      <div className="space-y-16">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
          <div className={`p-10 rounded-[40px] border ${isPrint ? 'border-black' : 'bg-background/40 border-cardAccent'}`}>
            <h4 className="text-xs font-black text-secondary uppercase tracking-[0.2em] mb-10 border-b border-cardAccent pb-4">الإيرادات (Incomes)</h4>
            <div className="flex justify-between items-center mb-6">
              <span className="font-bold text-textPrimary">صافي المبيعات (+)</span>
              <span className="text-2xl font-black text-accentGreen">{sales.toLocaleString()} <span className="text-xs">{currency}</span></span>
            </div>
          </div>
          <div className={`p-10 rounded-[40px] border ${isPrint ? 'border-black' : 'bg-background/40 border-cardAccent'}`}>
            <h4 className="text-xs font-black text-secondary uppercase tracking-[0.2em] mb-10 border-b border-cardAccent pb-4">التكاليف والمصروفات</h4>
            <div className="flex justify-between items-center mb-6">
              <span className="font-bold text-textPrimary">تكلفة البضاعة المباعة (COGS) (-)</span>
              <span className="text-2xl font-black text-red-400">{cogs.toLocaleString()} <span className="text-xs">{currency}</span></span>
            </div>
            <div className="flex justify-between items-center mb-6">
              <span className="font-bold text-textPrimary">المصاريف التشغيلية (-)</span>
              <span className="text-2xl font-black text-red-400">{generalExpenses.toLocaleString()} <span className="text-xs">{currency}</span></span>
            </div>
          </div>
        </div>
        <div className={`p-16 rounded-[60px] text-center border-4 relative overflow-hidden ${netProfit >= 0 ? 'border-accentGreen/30 bg-accentGreen/5' : 'border-red-500/30 bg-red-500/5'}`}>
          <h3 className="text-xl font-black text-secondary mb-4 relative z-10">صافي الربح / الخسارة للفترة المختارة</h3>
          <div className={`text-7xl font-black relative z-10 ${netProfit >= 0 ? 'text-accentGreen' : 'text-red-500'} ${netProfit >= 0 ? 'glow-primary' : ''}`}>
            {netProfit.toLocaleString()} <span className="text-3xl font-bold">{currency}</span>
          </div>
        </div>
      </div>
    );
  }

  if (type === 'top_items') {
    const rows = Array.isArray(serverData.items) ? serverData.items : [];
    return (
      <div className="rounded-[32px] overflow-hidden border border-cardAccent bg-surface/20">
        <table className="w-full text-sm text-right">
          <thead className="bg-background/50 border-b border-cardAccent">
            <tr>
              <th className="px-6 py-4">الصنف</th>
              <th className="px-6 py-4 text-center">الكمية</th>
              <th className="px-6 py-4 text-center">المبيعات</th>
              <th className="px-6 py-4 text-center">التكلفة</th>
              <th className="px-6 py-4 text-left">الربح</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cardAccent">
            {rows.map((r: any) => (
              <tr key={r.menuItemId}>
                <td className="px-6 py-4 font-bold text-textPrimary">{language === 'ar' ? r.nameAr : r.nameEn}</td>
                <td className="px-6 py-4 text-center font-black">{r.quantity}</td>
                <td className="px-6 py-4 text-center">{Number(r.revenue || 0).toLocaleString()} {currency}</td>
                <td className="px-6 py-4 text-center text-secondary">{Number(r.cost || 0).toLocaleString()} {currency}</td>
                <td className="px-6 py-4 text-left font-black text-accentGreen">{Number(r.profit || 0).toLocaleString()} {currency}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (type === 'hourly') {
    const rows = (Array.isArray(serverData.hours) ? serverData.hours : []).filter((h: any) => h.orderCount > 0 || h.netSales > 0);
    return (
      <div className="rounded-[32px] overflow-hidden border border-cardAccent bg-surface/20">
        <table className="w-full text-sm text-right">
          <thead className="bg-background/50 border-b border-cardAccent">
            <tr>
              <th className="px-6 py-4">الساعة (توقيت القاهرة)</th>
              <th className="px-6 py-4 text-center">عدد الطلبات</th>
              <th className="px-6 py-4 text-left">صافي المبيعات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cardAccent">
            {rows.map((h: any) => (
              <tr key={h.hour}>
                <td className="px-6 py-4 font-black text-textPrimary">{String(h.hour).padStart(2, '0')}:00</td>
                <td className="px-6 py-4 text-center font-bold">{h.orderCount}</td>
                <td className="px-6 py-4 text-left font-black text-primary">{Number(h.netSales || 0).toLocaleString()} {currency}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (type === 'cashiers') {
    const rows = Array.isArray(serverData.cashiers) ? serverData.cashiers : [];
    return (
      <div className="rounded-[32px] overflow-hidden border border-cardAccent bg-surface/20">
        <table className="w-full text-sm text-right">
          <thead className="bg-background/50 border-b border-cardAccent">
            <tr>
              <th className="px-6 py-4">الكاشير</th>
              <th className="px-6 py-4 text-center">الفواتير</th>
              <th className="px-6 py-4 text-center">الخصومات</th>
              <th className="px-6 py-4 text-center">الإلغاءات</th>
              <th className="px-6 py-4 text-left">صافي المبيعات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cardAccent">
            {rows.map((c: any) => (
              <tr key={c.userId}>
                <td className="px-6 py-4 font-bold text-textPrimary">{c.name}</td>
                <td className="px-6 py-4 text-center font-black">{c.orderCount}</td>
                <td className="px-6 py-4 text-center text-amber-500">{Number(c.discounts || 0).toLocaleString()} {currency}</td>
                <td className="px-6 py-4 text-center text-red-500">{c.voidCount} ({Number(c.voidAmount || 0).toLocaleString()})</td>
                <td className="px-6 py-4 text-left font-black text-accentGreen">{Number(c.netSales || 0).toLocaleString()} {currency}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (type === 'shifts_report') {
    const rows = Array.isArray(serverData.shifts) ? serverData.shifts : [];
    return (
      <div className="rounded-[32px] overflow-hidden border border-cardAccent bg-surface/20">
        <table className="w-full text-sm text-right">
          <thead className="bg-background/50 border-b border-cardAccent">
            <tr>
              <th className="px-6 py-4">المستخدم</th>
              <th className="px-6 py-4 text-center">الحالة</th>
              <th className="px-6 py-4 text-center">صافي المبيعات</th>
              <th className="px-6 py-4 text-center">المتوقع / الفعلي</th>
              <th className="px-6 py-4 text-left">الفرق</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cardAccent">
            {rows.map((sh: any) => (
              <tr key={sh.id}>
                <td className="px-6 py-4 font-bold text-textPrimary">{sh.userName}</td>
                <td className="px-6 py-4 text-center">{sh.status === 'open' ? 'مفتوحة' : 'مغلقة'}</td>
                <td className="px-6 py-4 text-center font-black text-primary">{Number(sh.netSales || 0).toLocaleString()} {currency}</td>
                <td className="px-6 py-4 text-center">{sh.expectedBalance ?? '-'} / {sh.endBalance ?? '-'}</td>
                <td className={`px-6 py-4 text-left font-black ${(sh.variance || 0) < 0 ? 'text-red-500' : 'text-accentGreen'}`}>
                  {sh.variance !== null && sh.variance !== undefined ? `${Number(sh.variance).toLocaleString()} ${currency}` : '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (type === 'inventory') {
    const totalInventoryValue = inventory.reduce((s: number, item: any) => {
      const qty = Object.values(item.warehouseQuantities).reduce((a: any, b: any) => a + b, 0);
      return s + (qty as number * item.costPerUnit);
    }, 0);
    return (
      <div className="space-y-12">
        {!isPrint && <SummaryCard title="إجمالي القيمة المالية للمخزون" value={totalInventoryValue} currency={currency} color="text-orange-400" />}
        <div className={`rounded-[32px] overflow-hidden border ${isPrint ? 'border-black' : 'border-cardAccent bg-surface/20'}`}>
          <table className="w-full text-sm text-right">
            <thead className={isPrint ? 'border-b-2 border-black bg-gray-100' : 'bg-background/50 border-b border-cardAccent'}>
              <tr>
                <th className="px-6 py-5">الصنف</th>
                <th className="px-6 py-5 text-center">الكمية الحالية</th>
                <th className="px-6 py-5 text-center">سعر التكلفة</th>
                <th className="px-6 py-5 text-left">قيمة المخزون</th>
              </tr>
            </thead>
            <tbody className={isPrint ? '' : 'divide-y divide-cardAccent'}>
              {inventory.map((item: any) => {
                const qty = Object.values(item.warehouseQuantities).reduce((a: any, b: any) => a + b, 0) as number;
                return (
                  <tr key={item.id} className={isPrint ? 'border-b' : 'hover:bg-background/60 transition-colors'}>
                    <td className="px-6 py-5 font-bold">{language === 'ar' ? item.nameAr : item.nameEn}</td>
                    <td className="px-6 py-5 text-center font-black">{qty} <span className="text-[10px] text-secondary">{item.unit}</span></td>
                    <td className="px-6 py-5 text-center text-xs opacity-70">{item.costPerUnit}</td>
                    <td className="px-6 py-5 text-left font-black text-orange-400">{(qty * item.costPerUnit).toLocaleString()} {currency}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (type === 'expenses') {
    const expenses = filteredTreasury.filter(isOperatingTreasuryExpense);
    const totalExpenses = expenses.reduce((s: number, t: any) => s + t.amount, 0);
    return (
      <div className="space-y-12">
        {!isPrint && <SummaryCard title="إجمالي المصاريف" value={totalExpenses} currency={currency} color="text-red-500" />}
        <div className={`rounded-[32px] overflow-hidden border ${isPrint ? 'border-black' : 'border-cardAccent bg-surface/20'}`}>
          <table className="w-full text-sm text-right">
            <thead className={isPrint ? 'border-b-2 border-black bg-gray-100' : 'bg-background/50 border-b border-cardAccent'}>
              <tr>
                <th className="px-6 py-5">التاريخ</th>
                <th className="px-6 py-5">البند / البيان</th>
                <th className="px-6 py-5 text-left">المبلغ</th>
              </tr>
            </thead>
            <tbody className={isPrint ? '' : 'divide-y divide-cardAccent'}>
              {expenses.map((e: any) => (
                <tr key={e.id} className={isPrint ? 'border-b' : 'hover:bg-background/60 transition-colors'}>
                  <td className="px-6 py-5 text-xs opacity-60">{new Date(e.date).toLocaleDateString()}</td>
                  <td className="px-6 py-5 font-bold text-textPrimary">{e.description}</td>
                  <td className="px-6 py-5 text-left font-black text-red-500">{e.amount.toLocaleString()} {currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return <div className="p-20 text-center text-secondary italic font-bold">لا توجد بيانات متاحة لهذا التقرير في هذه الفترة.</div>;
};

const SummaryCard = ({ title, value, currency, color }: any) => (
  <div className="bg-background/40 p-8 rounded-[32px] border border-cardAccent shadow-inner">
    <p className="text-[10px] font-black text-secondary uppercase tracking-widest mb-3">{title}</p>
    <h4 className={`text-3xl font-black ${color}`}>
      {typeof value === 'number' ? value.toLocaleString() : value}
      <span className="text-xs ml-1 opacity-50">{currency}</span>
    </h4>
  </div>
);

export default Reports;
