import { DateRangeFilter } from '../../components/ui/filters/DateRangeFilter';
import { DateRange, isInRange } from '../../utils/dateRange';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { api, AuditLogEntry } from '../../services/api';

const ACTION_LABELS: Record<string, { label: string; tone: 'info' | 'success' | 'warn' | 'danger' }> = {
  'auth.login': { label: 'تسجيل دخول إلى النظام', tone: 'info' },
  'auth.logout': { label: 'تسجيل خروج من النظام', tone: 'info' },
  'auth.password_change': { label: 'تغيير كلمة المرور', tone: 'warn' },
  'auth.migration_duplicate_username': { label: 'تعارض اسم مستخدم أثناء الترحيل', tone: 'warn' },
  'sale.create': { label: 'إنشاء فاتورة بيع', tone: 'success' },
  'sale.void': { label: 'إلغاء فاتورة بيع', tone: 'danger' },
  'sale.payment_change': { label: 'تعديل طريقة دفع فاتورة', tone: 'warn' },
  'menu.availability': { label: 'تغيير توفر صنف (متاح / Out of stock)', tone: 'warn' },
  'shift.open': { label: 'فتح وردية جديدة', tone: 'success' },
  'shift.close': { label: 'إغلاق وردية وجرد الدرج', tone: 'info' },
  'cash.expense': { label: 'صرف مصروف من درج النقدية', tone: 'warn' },
  'purchase.create': { label: 'تسجيل فاتورة مشتريات', tone: 'success' },
  'purchase.void': { label: 'إلغاء فاتورة مشتريات', tone: 'danger' },
  'stock.transfer': { label: 'تحويل مخزون بين المخازن', tone: 'info' },
  'stock.count': { label: 'جرد وتسوية المخزون', tone: 'warn' },
  'customer.collect': { label: 'تحصيل مديونية من عميل', tone: 'success' },
  'supplier.pay': { label: 'سداد مستحقات لمورد', tone: 'warn' },
  'employee.save': { label: 'إضافة أو حفظ بيانات موظف', tone: 'info' },
  'employee.update': { label: 'تحديث بيانات موظف', tone: 'info' },
  'employee.delete': { label: 'حذف موظف', tone: 'danger' },
  'role.create': { label: 'إنشاء دور صلاحيات جديد', tone: 'success' },
  'role.update': { label: 'تعديل صلاحيات دور', tone: 'warn' },
  'role.reset': { label: 'استعادة الصلاحيات الافتراضية لدور', tone: 'info' },
  'role.delete': { label: 'حذف دور مخصص', tone: 'danger' },
  'user.unlock': { label: 'فك قفل حساب مستخدم', tone: 'success' },
  'table.void_line': { label: 'إلغاء صنف من فاتورة طاولة', tone: 'danger' },
  'loyalty.adjust': { label: 'تعديل نقاط ولاء عميل', tone: 'warn' },
};

const ENTITY_LABELS: Record<string, string> = {
  user: 'مستخدم',
  employee: 'موظف',
  role: 'دور صلاحيات',
  order: 'طلب',
  sale: 'فاتورة بيع',
  shift: 'وردية',
  purchase: 'فاتورة شراء',
  customer: 'عميل',
  supplier: 'مورد',
  inventory: 'مخزون',
  table: 'طاولة',
  treasury: 'خزينة',
  loyalty: 'نقاط الولاء',
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'مدير النظام',
  manager: 'مدير فرع',
  accountant: 'محاسب',
  cashier: 'كاشير',
  chef: 'شيف',
  waiter: 'ويتر',
  barista: 'باريستا',
  inventory_manager: 'أمين مخزن',
  purchasing_officer: 'مسؤول مشتريات',
};

const DETAIL_KEY_LABELS: Record<string, string> = {
  amount: 'المبلغ',
  total: 'الإجمالي',
  paymentMethod: 'طريقة الدفع',
  oldMethod: 'الطريقة السابقة',
  newMethod: 'الطريقة الجديدة',
  reason: 'السبب',
  role: 'الدور',
  status: 'الحالة',
  username: 'اسم المستخدم',
  startBalance: 'رصيد البداية',
  expectedBalance: 'الرصيد المتوقع',
  actualBalance: 'الرصيد الفعلي',
  variance: 'الفرق',
  netSales: 'صافي المبيعات',
  grantsCount: 'عدد الصلاحيات',
  nameAr: 'الاسم',
  beforeBalance: 'الرصيد قبل',
  afterBalance: 'الرصيد بعد',
  restock: 'إرجاع للمخزون',
  invoiceNumber: 'رقم الفاتورة',
  fromWarehouseId: 'من مخزن',
  toWarehouseId: 'إلى مخزن',
  quantity: 'الكمية',
  delta: 'التغير',
  points: 'النقاط',
  note: 'ملاحظة',
};

const VALUE_LABELS: Record<string, string> = {
  cash: 'نقدي',
  instapay: 'إنستاباي',
  credit: 'آجل',
  active: 'نشط',
  inactive: 'موقوف',
  open: 'مفتوحة',
  closed: 'مغلقة',
  true: 'نعم',
  false: 'لا',
};

function formatDetailValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'نعم' : 'لا';
  if (typeof val === 'number') return val.toLocaleString('ar-EG');
  const s = String(val);
  if (VALUE_LABELS[s]) return VALUE_LABELS[s];
  if (ROLE_LABELS[s]) return ROLE_LABELS[s];
  return s;
}

function formatDetailsArabic(details?: Record<string, unknown>): string[] {
  if (!details || typeof details !== 'object') return [];
  return Object.entries(details)
    .filter(([k, v]) => v !== undefined && v !== null && v !== '' && k !== 'name')
    .map(([k, v]) => {
      const label = DETAIL_KEY_LABELS[k] || k;
      return `${label}: ${formatDetailValue(v)}`;
    });
}

const TONE_CLASSES = {
  info: 'bg-primary/10 text-primary border-primary/20',
  success: 'bg-accentGreen/10 text-accentGreen border-accentGreen/20',
  warn: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
  danger: 'bg-red-500/10 text-red-500 border-red-500/20',
};

const AuditLogs: React.FC = () => {
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.auditLogs.list(200);
      setLogs(data);
      setError(null);
    } catch (err: any) {
      setError(
        !navigator.onLine
          ? 'لا يوجد اتصال بالإنترنت لعرض أحدث حركات سجل المراقبة.'
          : (err?.message || 'تعذر تحميل سجل المراقبة من السيرفر.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const tick = () => {
      if (active) void load();
    };
    tick();
    const interval = window.setInterval(tick, 10000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [load]);

  const enrichedLogs = useMemo(() => {
    return logs.map(log => {
      const actionMeta = ACTION_LABELS[log.action] || { label: log.action, tone: 'info' as const };
      const entityLabel = log.entityType ? (ENTITY_LABELS[log.entityType] || log.entityType) : '';
      const roleLabel = log.role ? (ROLE_LABELS[log.role] || log.role) : 'النظام';
      const detailParts = formatDetailsArabic(log.details);
      return {
        ...log,
        actionLabel: actionMeta.label,
        tone: actionMeta.tone,
        entityLabel,
        roleLabel,
        detailParts,
      };
    });
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inRange = enrichedLogs.filter(log => isInRange(log.createdAt, range));
    if (!q) return inRange;
    return inRange.filter(log =>
      (log.username || '').toLowerCase().includes(q) ||
      log.actionLabel.toLowerCase().includes(q) ||
      log.entityLabel.toLowerCase().includes(q) ||
      log.roleLabel.toLowerCase().includes(q) ||
      log.detailParts.some(p => p.toLowerCase().includes(q))
    );
  }, [enrichedLogs, query, range]);

  return (
    <div className="space-y-6 font-cairo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-textPrimary">سجل المراقبة</h2>
          <p className="text-secondary text-xs font-bold mt-1">
            تتبع فوري وموثق لعمليات الدخول، البيع، الإلغاء، المخزون، والصلاحيات لجميع المديرين والموظفين
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="px-4 py-2.5 bg-surface border border-cardAccent rounded-xl text-sm font-bold text-textPrimary outline-none w-60"
            placeholder="بحث بالمستخدم أو الحركة..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <DateRangeFilter from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
          <button
            onClick={() => void load()}
            className="p-2.5 bg-surface border border-cardAccent rounded-xl text-secondary hover:text-primary transition-colors"
            title="تحديث السجل"
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 rounded-2xl px-4 py-3 text-sm font-bold flex items-center gap-2">
          <WifiOff size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-surface border border-cardAccent rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-cardAccent flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity size={16} className="text-primary" />
            <h3 className="font-black text-textPrimary">السجل الرسمي ({filteredLogs.length})</h3>
          </div>
          <span className="text-xs text-secondary font-bold flex items-center gap-1">
            <ShieldCheck size={14} className="text-accentGreen" /> محفوظ في قاعدة البيانات
          </span>
        </div>
        <div className="max-h-[560px] overflow-y-auto custom-scrollbar">
          {loading ? (
            <p className="p-6 text-secondary text-sm font-bold">جاري تحميل سجل المراقبة...</p>
          ) : filteredLogs.length === 0 ? (
            <p className="p-6 text-secondary text-sm font-bold">لا توجد حركات مسجلة مطابقة للبحث</p>
          ) : (
            filteredLogs.map(log => (
              <div key={log.id} className="px-5 py-3.5 border-b border-cardAccent/50 flex flex-wrap items-start justify-between gap-3 hover:bg-background/40 transition-colors">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-lg text-xs font-black border ${TONE_CLASSES[log.tone]}`}>
                      {log.actionLabel}
                    </span>
                    {log.entityLabel && (
                      <span className="text-xs text-secondary font-bold">
                        ({log.entityLabel})
                      </span>
                    )}
                  </div>
                  <p className="text-secondary text-xs font-bold">
                    بواسطة: <span className="text-textPrimary font-black">{log.username || 'النظام'}</span> ({log.roleLabel})
                  </p>
                  {log.detailParts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {log.detailParts.map((part, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded-md bg-background border border-cardAccent text-[11px] font-bold text-textPrimary">
                          {part}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <p className="text-xs text-secondary font-bold whitespace-nowrap">
                  {new Date(log.createdAt).toLocaleString('ar-EG')}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default AuditLogs;
