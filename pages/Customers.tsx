import { SelectField } from '../components/ui/filters/SelectField';
import { useBulkSelection } from '../components/ui/bulk/useBulkSelection';
import { BulkBar, BulkAction, RowCheckbox } from '../components/ui/bulk/BulkBar';
import { DateRangeFilter } from '../components/ui/filters/DateRangeFilter';
import { notify } from '../store/toastStore';

import React, { useState } from 'react';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { usePermissions } from '../security/usePermissions';
import { Plus, Trash2, Phone, DollarSign, MapPin, XCircle, UserPlus, Search, LayoutGrid, List, FileDown, FileText, Gift } from 'lucide-react';
import { Customer } from '../types';
import { api, PartyLedgerEntry } from '../services/api';
import { exportExcel } from '../utils/excel';
import { toDateKey, todayKey } from '../utils/dateRange';

const Customers: React.FC = () => {
    const { customers, addCustomer, deleteCustomer, collectCustomerBalance, getCustomerStatement, refreshData, settings } = useData();
    const { t, language } = useLanguage();
    const { userRole } = useAuth();
    const perms = usePermissions();
    const { isOn } = useFeatures();
    const ar = language === 'ar';
    const loyaltyOn = isOn('page:loyalty');
    const canAdjustPoints = loyaltyOn && isOn('cap:loyalty.adjust') && perms.can('loyalty', 'manage');
    const currency = ar ? settings.currencyAr : settings.currencyEn;

    const [showModal, setShowModal] = useState(false);
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [searchQuery, setSearchQuery] = useState('');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [formCustomer, setFormCustomer] = useState({ name: '', phone: '', address: '', balance: 0 });
    const [payModal, setPayModal] = useState<{ show: boolean, customer?: Customer }>({ show: false });
    const [payAmount, setPayAmount] = useState(0);
    const [payMethod, setPayMethod] = useState<'cash' | 'instapay'>('cash');
    const [payBusy, setPayBusy] = useState(false);
    const [statementModal, setStatementModal] = useState<{ customer: Customer; entries: PartyLedgerEntry[] } | null>(null);
    const [pointsModal, setPointsModal] = useState<{ customer: Customer; data: any } | null>(null);
    const [adjPoints, setAdjPoints] = useState<string>('');
    const [adjReason, setAdjReason] = useState<string>('');
    const [adjType, setAdjType] = useState<'adjust' | 'opening'>('adjust');
    const [adjBusy, setAdjBusy] = useState(false);

    const handleAdd = () => {
        if (!formCustomer.name) {
            notify.warning(language === 'ar' ? 'يرجى إدخال اسم العميل' : 'Please enter customer name');
            return;
        }
        addCustomer({
            id: Date.now().toString(),
            name: formCustomer.name,
            phone: formCustomer.phone,
            address: formCustomer.address,
            balance: Number(formCustomer.balance),
            createdAt: new Date().toISOString(),
        });
        setShowModal(false);
        setFormCustomer({ name: '', phone: '', address: '', balance: 0 });
    };

    const filteredCustomers = customers.filter((c) => {
        const customerDate = (c.createdAt || '').split('T')[0];
        const matchesSearch =
            c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (c.phone || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
            (c.address || '').toLowerCase().includes(searchQuery.toLowerCase());
        const matchesFrom = !dateFrom || (!!customerDate && customerDate >= dateFrom);
        const matchesTo = !dateTo || (!!customerDate && customerDate <= dateTo);
        return matchesSearch && matchesFrom && matchesTo;
    });

    const bulk = useBulkSelection(filteredCustomers);
    const bulkActions: BulkAction[] = [
        { value: 'delete', label: 'حذف المحدد', danger: true, run: (id) => deleteCustomer(id) },
    ];

    const exportCustomersExcel = () => {
        void exportExcel({
            fileName: `العملاء - ${todayKey()}`,
            sheet: 'العملاء',
            title: `${settings.restaurantNameAr} - العملاء`,
            subtitle: todayKey(),
            columns: [
                { header: 'الاسم', width: 28 }, { header: 'الهاتف', width: 18 }, { header: 'العنوان', width: 40 },
                { header: 'الرصيد', width: 16, kind: 'money' }, { header: 'تاريخ الإضافة', width: 16 },
            ],
            rows: filteredCustomers.map(c => [c.name, c.phone, c.address, Number(c.balance || 0), toDateKey(c.createdAt)]),
            summary: [
                { label: 'عدد العملاء', value: filteredCustomers.length },
                { label: 'إجمالي الأرصدة', value: filteredCustomers.reduce((s, c) => s + Number(c.balance || 0), 0), money: true },
            ],
        });
    };

    const handlePayDebt = async () => {
        if (!payModal.customer || payAmount <= 0) return;
        setPayBusy(true);
        try {
            await collectCustomerBalance(payModal.customer.id, payAmount, payMethod, 'تحصيل من شاشة العملاء');
            notify.success(language === 'ar' ? 'تم تحصيل المبلغ بنجاح' : 'Collected successfully');
            setPayModal({ show: false });
            setPayAmount(0);
        } catch (err: any) {
            notify.error(err?.message || 'تعذر التحصيل');
        } finally {
            setPayBusy(false);
        }
    };

    const handleOpenStatement = async (c: Customer) => {
        try {
            const stmt = await getCustomerStatement(c.id);
            setStatementModal(stmt);
        } catch (err: any) {
            notify.error(err?.message || 'تعذر تحميل كشف الحساب');
        }
    };

    const handleOpenPoints = async (c: Customer) => {
        try {
            const data = await api.loyalty.getCustomerPoints(c.id);
            setPointsModal({ customer: c, data });
            setAdjPoints('');
            setAdjReason('');
            setAdjType('adjust');
        } catch (err: any) {
            notify.error(err?.message || (ar ? 'تعذر تحميل كشف النقاط' : 'Failed to load points'));
        }
    };

    const handleAdjustPoints = async () => {
        if (!pointsModal || adjBusy) return;
        const pts = Math.trunc(Number(adjPoints));
        if (!adjPoints.trim() || !Number.isFinite(pts) || pts === 0) {
            notify.error(ar ? 'أدخل عدد نقاط صحيح غير صفر (+ أو -)' : 'Enter a non-zero integer');
            return;
        }
        if (!adjReason.trim()) {
            notify.error(ar ? 'سبب التعديل إجباري' : 'Reason is required');
            return;
        }
        setAdjBusy(true);
        try {
            await api.loyalty.adjustCustomerPoints(pointsModal.customer.id, { points: pts, reason: adjReason.trim(), type: adjType });
            notify.success(ar ? 'تم تعديل نقاط العميل' : 'Points adjusted');
            const fresh = await api.loyalty.getCustomerPoints(pointsModal.customer.id);
            setPointsModal({ customer: pointsModal.customer, data: fresh });
            setAdjPoints('');
            setAdjReason('');
            void refreshData();
        } catch (err: any) {
            notify.error(err?.message || (ar ? 'تعذر تعديل النقاط' : 'Failed to adjust points'));
        } finally {
            setAdjBusy(false);
        }
    };

    return (
        <div className="space-y-8 pb-12 font-cairo">
            <div className="flex flex-wrap justify-between items-center gap-4">
                <div>
                    <h2 className="text-3xl font-black text-textPrimary">{t('customers')}</h2>
                    <p className="text-secondary text-xs mt-1 font-bold">إدارة قاعدة العملاء وتتبع المديونيات</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <button onClick={exportCustomersExcel} className="flex items-center gap-2 bg-surface text-secondary border border-cardAccent px-4 py-3 rounded-2xl hover:text-accentGreen transition-all font-black text-sm">
                        <FileDown size={16} className="text-accentGreen" /> تصدير إكسيل
                    </button>
                    {/* View Mode Toggle */}
                    <div className="flex bg-surface rounded-xl border border-cardAccent p-1">
                        <button
                            onClick={() => setViewMode('grid')}
                            className={`p-2.5 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-primary text-background' : 'text-secondary hover:text-textPrimary'}`}
                            title="عرض شبكي"
                        >
                            <LayoutGrid size={18} />
                        </button>
                        <button
                            onClick={() => setViewMode('list')}
                            className={`p-2.5 rounded-lg transition-all ${viewMode === 'list' ? 'bg-primary text-background' : 'text-secondary hover:text-textPrimary'}`}
                            title="عرض قائمة"
                        >
                            <List size={18} />
                        </button>
                    </div>
                    <button onClick={() => setShowModal(true)} className="flex items-center gap-2 bg-primary text-background px-8 py-3.5 rounded-2xl hover:scale-105 transition-all glow-primary font-black text-sm">
                        <UserPlus size={20} /> {t('add')}
                    </button>
                </div>
            </div>

            <div className="bg-surface p-4 rounded-3xl border border-cardAccent grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                <div className="relative md:col-span-2">
                    <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary" />
                    <input
                        className="w-full pr-10 pl-3 py-3 bg-background border border-cardAccent rounded-xl text-sm font-bold text-textPrimary outline-none"
                        placeholder="بحث باسم العميل أو الهاتف..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                <DateRangeFilter
                    from={dateFrom}
                    to={dateTo}
                    onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
                />
            </div>

            <BulkBar
                itemLabel="عميل"
                total={filteredCustomers.length}
                selectedCount={bulk.selectedCount}
                allSelected={bulk.allSelected}
                selectedIds={bulk.selectedIds}
                onToggleAll={bulk.toggleAll}
                onClear={bulk.clear}
                actions={bulkActions}
            />

            {/* Grid View */}
            {viewMode === 'grid' && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {filteredCustomers.map(c => (
                        <div key={c.id} className={`bg-surface p-8 rounded-[32px] border transition-all group relative overflow-hidden ${bulk.isSelected(c.id) ? 'border-primary ring-2 ring-primary/40' : 'border-cardAccent hover:border-primary/40'}`}>
                            <div className="absolute top-4 left-4 z-20">
                                <RowCheckbox checked={bulk.isSelected(c.id)} onToggle={() => bulk.toggle(c.id)} label={`تحديد ${c.name}`} />
                            </div>
                            <div className="flex items-start justify-between relative z-10 mb-6">
                                <div className="flex items-center gap-4">
                                    <div className="w-16 h-16 rounded-[22px] bg-background flex items-center justify-center font-black text-2xl text-primary border border-cardAccent">
                                        {c.name.charAt(0)}
                                    </div>
                                    <div>
                                        <h3 className="font-black text-textPrimary text-lg">{c.name}</h3>
                                        <p className="text-xs text-secondary font-bold flex items-center gap-1"><Phone size={12} /> {c.phone || '-'}</p>
                                    </div>
                                </div>
                                <div className="flex gap-1 ml-4 opacity-0 group-hover:opacity-100 transition-opacity">
                                    {loyaltyOn && (
                                        <button onClick={() => void handleOpenPoints(c)} title="كشف النقاط" aria-label="كشف النقاط" className="p-2.5 bg-background border border-cardAccent text-primary rounded-xl hover:bg-primary hover:text-white transition-all"><Gift size={16} /></button>
                                    )}
                                    <button onClick={() => void handleOpenStatement(c)} title="كشف حساب" aria-label="كشف حساب" className="p-2.5 bg-background border border-cardAccent text-primary rounded-xl hover:bg-primary hover:text-white transition-all"><FileText size={16} /></button>
                                    <button onClick={() => setPayModal({ show: true, customer: c })} title="تحصيل" aria-label="تحصيل" className="p-2.5 bg-background border border-cardAccent text-accentGreen rounded-xl hover:bg-accentGreen hover:text-white transition-all"><DollarSign size={16} /></button>
                                    <button onClick={() => deleteCustomer(c.id)} title="حذف" aria-label="حذف" className="p-2.5 bg-background border border-cardAccent text-red-500 rounded-xl hover:bg-red-500 hover:text-white transition-all"><Trash2 size={16} /></button>
                                </div>
                            </div>

                            <div className="bg-background rounded-2xl p-4 border border-cardAccent relative z-10 space-y-2">
                                <p className="text-xs text-secondary font-black uppercase tracking-widest mb-1">{t('balance')}</p>
                                <div className="flex items-center justify-between">
                                    <span className={`text-xl font-black ${c.balance > 0 ? 'text-red-500' : 'text-accentGreen'}`}>
                                        {c.balance.toLocaleString()} <span className="text-xs">{currency}</span>
                                    </span>
                                    {loyaltyOn ? (
                                        <button
                                            type="button"
                                            onClick={() => void handleOpenPoints(c)}
                                            className="px-2.5 py-1 rounded-lg bg-primary/15 text-primary text-xs font-black flex items-center gap-1"
                                        >
                                            <Gift size={13} /> {Number(c.pointsBalance || 0)} {ar ? 'نقطة' : 'pts'}
                                        </button>
                                    ) : (
                                        <MapPin size={16} className="text-secondary opacity-30" />
                                    )}
                                </div>
                            </div>
                            <div className="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-full blur-3xl -mr-12 -mt-12 pointer-events-none group-hover:bg-primary/10 transition-colors" />
                        </div>
                    ))}
                </div>
            )}

            {/* List View */}
            {viewMode === 'list' && (
                <div className="bg-surface rounded-[32px] border border-cardAccent overflow-hidden animate-in fade-in duration-500">
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-cardAccent bg-background/50">
                                <th className="w-12 p-5"><RowCheckbox checked={bulk.allSelected} onToggle={bulk.toggleAll} label="تحديد الكل" /></th>
                                <th className="text-right p-5 text-[10px] font-black text-secondary uppercase tracking-widest">العميل</th>
                                <th className="text-right p-5 text-[10px] font-black text-secondary uppercase tracking-widest">الهاتف</th>
                                <th className="text-right p-5 text-[10px] font-black text-secondary uppercase tracking-widest">العنوان</th>
                                <th className="text-right p-5 text-[10px] font-black text-secondary uppercase tracking-widest">الرصيد</th>
                                <th className="text-center p-5 text-[10px] font-black text-secondary uppercase tracking-widest">إجراءات</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredCustomers.map(c => (
                                <tr key={c.id} className={`border-b border-cardAccent/50 hover:bg-background/30 transition-colors ${bulk.isSelected(c.id) ? 'bg-primary/5' : ''}`}>
                                    <td className="w-12 p-5"><RowCheckbox checked={bulk.isSelected(c.id)} onToggle={() => bulk.toggle(c.id)} label={`تحديد ${c.name}`} /></td>
                                    <td className="p-5">
                                        <div className="flex items-center gap-4">
                                            <div className="w-12 h-12 rounded-xl bg-background flex items-center justify-center font-black text-lg text-primary border border-cardAccent">
                                                {c.name.charAt(0)}
                                            </div>
                                            <span className="font-black text-textPrimary">{c.name}</span>
                                        </div>
                                    </td>
                                    <td className="p-5">
                                        <span className="text-secondary font-bold">{c.phone || '-'}</span>
                                    </td>
                                    <td className="p-5">
                                        <span className="text-secondary font-bold">{c.address || '-'}</span>
                                    </td>
                                    <td className="p-5">
                                        <span className={`font-black ${c.balance > 0 ? 'text-red-500' : 'text-accentGreen'}`}>
                                            {c.balance.toLocaleString()}
                                        </span>
                                        <span className="text-xs text-secondary mr-1">{currency}</span>
                                    </td>
                                    <td className="p-5">
                                        <div className="flex justify-center gap-2">
                                            {loyaltyOn && (
                                                <button onClick={() => void handleOpenPoints(c)} title="كشف النقاط" aria-label="كشف النقاط" className="p-2.5 bg-background border border-cardAccent text-primary rounded-lg hover:bg-primary hover:text-white transition-all"><Gift size={14} /></button>
                                            )}
                                            <button onClick={() => handleOpenStatement(c)} title="كشف حساب" aria-label="كشف حساب" className="p-2.5 bg-background border border-cardAccent text-primary rounded-lg hover:bg-primary hover:text-background transition-all"><FileText size={14} /></button>
                                            <button onClick={() => setPayModal({ show: true, customer: c })} title="تحصيل" className="p-2.5 bg-background border border-cardAccent text-accentGreen rounded-lg hover:bg-accentGreen hover:text-white transition-all"><DollarSign size={14} /></button>
                                            <button onClick={() => deleteCustomer(c.id)} title="حذف" className="p-2.5 bg-background border border-cardAccent text-red-500 rounded-lg hover:bg-red-500 hover:text-white transition-all"><Trash2 size={14} /></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Add Customer Modal */}
            {showModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/80 backdrop-blur-md p-6">
                    <div className="bg-surface rounded-[40px] border border-cardAccent w-full max-w-md shadow-2xl p-10 animate-in fade-in zoom-in duration-300">
                        <div className="flex justify-between items-center mb-8">
                            <h3 className="text-2xl font-black text-textPrimary">{language === 'ar' ? 'إضافة عميل جديد' : 'Add New Customer'}</h3>
                            <button onClick={() => setShowModal(false)} className="text-secondary hover:text-white transition-colors"><XCircle size={32} /></button>
                        </div>

                        <div className="space-y-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-secondary uppercase tracking-widest block mr-2">{t('name')}</label>
                                <input
                                    className="w-full p-4 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
                                    value={formCustomer.name}
                                    onChange={e => setFormCustomer({ ...formCustomer, name: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-secondary uppercase tracking-widest block mr-2">{t('phone')}</label>
                                <input
                                    className="w-full p-4 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
                                    value={formCustomer.phone}
                                    onChange={e => setFormCustomer({ ...formCustomer, phone: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-secondary uppercase tracking-widest block mr-2">{t('address')}</label>
                                <input
                                    className="w-full p-4 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
                                    value={formCustomer.address}
                                    onChange={e => setFormCustomer({ ...formCustomer, address: e.target.value })}
                                />
                            </div>

                            <button
                                onClick={handleAdd}
                                className="w-full bg-primary text-background py-5 rounded-2xl font-black text-lg glow-primary mt-4 hover:scale-[1.02] transition-transform"
                            >
                                حفظ بيانات العميل
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Pay Modal */}
            {payModal.show && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6">
                    <div className="bg-surface rounded-[40px] border border-cardAccent w-full max-w-md shadow-2xl p-10">
                        <h3 className="text-2xl font-black text-textPrimary mb-2">{t('payDebt')}</h3>
                        <p className="text-secondary text-xs mb-8">{payModal.customer?.name}</p>
                        <div className="space-y-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-secondary uppercase tracking-widest mr-2">{t('amount')}</label>
                                <input type="number" className="w-full p-5 bg-background border border-cardAccent rounded-2xl text-textPrimary font-black text-2xl" value={payAmount} onChange={e => setPayAmount(Number(e.target.value))} />
                            </div>
                            <SelectField value={payMethod} onChange={(v: string) => setPayMethod(v as 'cash' | 'instapay')} className="w-full">
                                <option value="cash">نقدي (درج + خزينة)</option>
                                <option value="instapay">InstaPay</option>
                            </SelectField>
                            <button disabled={payBusy} onClick={handlePayDebt} className="w-full bg-accentGreen text-white py-5 rounded-2xl font-black text-lg shadow-xl active:scale-95 transition-all disabled:opacity-50">تأكيد التحصيل</button>
                            <button onClick={() => setPayModal({ show: false })} className="w-full text-secondary text-sm font-bold">إلغاء</button>
                        </div>
                    </div>
                </div>
            )}

            {statementModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6">
                    <div className="bg-surface rounded-[32px] border border-cardAccent w-full max-w-xl shadow-2xl p-8 space-y-4 max-h-[85vh] overflow-y-auto">
                        <div className="flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-black text-textPrimary">كشف حساب: {statementModal.customer.name}</h3>
                                <p className="text-xs text-secondary font-bold">الرصيد الحالي: {statementModal.customer.balance.toLocaleString()} {currency}</p>
                            </div>
                            <button onClick={() => setStatementModal(null)} className="text-secondary hover:text-textPrimary"><XCircle size={24} /></button>
                        </div>
                        <div className="space-y-2">
                            {statementModal.entries.length === 0 ? (
                                <p className="text-secondary text-sm font-bold">لا توجد حركات مسجلة</p>
                            ) : statementModal.entries.map(e => (
                                <div key={e.id} className="flex justify-between items-center p-3 bg-background rounded-xl border border-cardAccent text-sm">
                                    <div>
                                        <p className="font-black text-textPrimary">{e.note || e.kind}</p>
                                        <p className="text-[10px] text-secondary">{new Date(e.createdAt).toLocaleString('ar-EG')}</p>
                                    </div>
                                    <div className="text-left">
                                        <p className={`font-black ${e.amount >= 0 ? 'text-red-400' : 'text-accentGreen'}`}>{e.amount >= 0 ? '+' : ''}{e.amount.toLocaleString()} {currency}</p>
                                        <p className="text-[10px] text-secondary">الرصيد: {e.balanceAfter.toLocaleString()}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {pointsModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6">
                    <div className="bg-surface rounded-[32px] border border-cardAccent w-full max-w-xl shadow-2xl p-8 space-y-4 max-h-[85vh] overflow-y-auto">
                        <div className="flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-black text-textPrimary flex items-center gap-2">
                                    <Gift className="text-primary" size={20} />
                                    {ar ? `نقاط العميل: ${pointsModal.customer.name}` : `Points: ${pointsModal.customer.name}`}
                                </h3>
                                <p className="text-xs text-secondary font-bold mt-1">
                                    {ar
                                        ? `الرصيد: ${pointsModal.data.pointsBalance} نقطة · الطلبات: ${pointsModal.data.ordersCount} · إجمالي الصرف: ${Number(pointsModal.data.totalSpent || 0).toLocaleString()} ${currency}`
                                        : `Balance: ${pointsModal.data.pointsBalance} pts · Orders: ${pointsModal.data.ordersCount}`}
                                </p>
                            </div>
                            <button onClick={() => setPointsModal(null)} aria-label="إغلاق" className="text-secondary hover:text-textPrimary"><XCircle size={24} /></button>
                        </div>

                        {canAdjustPoints && (
                            <div className="p-4 bg-background rounded-2xl border border-cardAccent space-y-3">
                                <p className="text-xs font-black text-primary">{ar ? 'تعديل النقاط يدويًا (للمدير)' : 'Manual Points Adjustment'}</p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <input
                                        type="number"
                                        placeholder={ar ? 'النقاط (+ أو -)' : 'Points (+/-)'}
                                        value={adjPoints}
                                        disabled={adjBusy}
                                        onChange={e => setAdjPoints(e.target.value)}
                                        className="px-3 py-2 text-sm font-black text-center"
                                    />
                                    <SelectField value={adjType} onChange={(v: string) => setAdjType(v as 'adjust' | 'opening')}>
                                        <option value="adjust">{ar ? 'تعديل يدوي' : 'Adjustment'}</option>
                                        <option value="opening">{ar ? 'نقاط افتتاحية' : 'Opening points'}</option>
                                    </SelectField>
                                    <input
                                        type="text"
                                        placeholder={ar ? 'السبب (إجباري)' : 'Reason (required)'}
                                        value={adjReason}
                                        disabled={adjBusy}
                                        onChange={e => setAdjReason(e.target.value)}
                                        className="px-3 py-2 text-sm font-bold"
                                    />
                                </div>
                                <button
                                    type="button"
                                    disabled={adjBusy}
                                    onClick={() => void handleAdjustPoints()}
                                    className="w-full py-2.5 rounded-xl bg-primary text-white font-black text-sm disabled:opacity-50"
                                >
                                    {adjBusy ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'تأكيد تعديل النقاط' : 'Apply Adjustment')}
                                </button>
                            </div>
                        )}

                        <div className="space-y-2">
                            {(pointsModal.data.entries || []).length === 0 ? (
                                <p className="text-secondary text-sm font-bold text-center py-6">{ar ? 'لا توجد حركات نقاط مسجلة' : 'No points history yet'}</p>
                            ) : pointsModal.data.entries.map((e: any) => (
                                <div key={e.id} className="flex justify-between items-center p-3 bg-background rounded-xl border border-cardAccent text-sm">
                                    <div>
                                        <p className="font-black text-textPrimary">{e.reason || e.type}</p>
                                        <p className="text-xs text-secondary">{new Date(e.createdAt).toLocaleString('ar-EG')}</p>
                                    </div>
                                    <div className="text-left">
                                        <p className={`font-black ${e.points >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                                            {e.points >= 0 ? '+' : ''}{e.points} {ar ? 'نقطة' : 'pts'}
                                        </p>
                                        <p className="text-xs text-secondary">{ar ? 'الرصيد:' : 'Balance:'} {e.balanceAfter}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Customers;
