import React, { useEffect, useState } from 'react';
import { Gift, Plus, Settings2, Users, BarChart3, CheckCircle2, PauseCircle, Sparkles } from 'lucide-react';
import { api } from '../services/api';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { notify } from '../store/toastStore';
import { Button, Input } from '../components/ui/Atoms';
import { Modal } from '../components/ui/Modal';
import { describeRuleAr, DEFAULT_LOYALTY_SETTINGS, type LoyaltyRule, type LoyaltySettings } from '../core/loyalty/engine.mjs';

const RULE_TEMPLATES: Array<{ label: string; rule: Partial<LoyaltyRule> }> = [
  {
    label: 'أي عميل من طلبه الـ 5 ياخد 5%',
    rule: { name: 'خصم 5% من الطلب الخامس', scopeType: 'all', scopeIds: [], conditionType: 'min_orders', conditionValue: 5, rewardType: 'percent', rewardValue: 5, maxDiscount: 50, active: true },
  },
  {
    label: 'كل طلب عاشر عليه 20 ج.م',
    rule: { name: 'كل طلب عاشر 20 جنيه', scopeType: 'all', scopeIds: [], conditionType: 'every_nth', conditionValue: 10, rewardType: 'fixed', rewardValue: 20, maxDiscount: 0, active: true },
  },
  {
    label: 'عملاء VIP بعد 3 طلبات: نقاط ×2',
    rule: { name: 'مضاعف نقاط VIP ×2', scopeType: 'groups', scopeIds: [], conditionType: 'min_orders', conditionValue: 3, rewardType: 'multiplier', rewardValue: 2, active: true },
  },
];

const Loyalty: React.FC = () => {
  const { customers, settings: appSettings } = useData();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const currency = ar ? appSettings.currencyAr : appSettings.currencyEn;

  const [tab, setTab] = useState<'rules' | 'settings' | 'groups' | 'report'>('rules');
  const [rules, setRules] = useState<LoyaltyRule[]>([]);
  const [loySettings, setLoySettings] = useState<LoyaltySettings>(DEFAULT_LOYALTY_SETTINGS);
  const [groups, setGroups] = useState<Array<{ id: string; name: string; customerIds: string[] }>>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [ruleModal, setRuleModal] = useState<Partial<LoyaltyRule> | null>(null);
  const [groupModal, setGroupModal] = useState<{ id?: string; name: string; customerIds: string[] } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [r, s, g, rep] = await Promise.all([
        api.loyalty.listRules(),
        api.loyalty.getSettings(),
        api.loyalty.listGroups(),
        api.loyalty.report().catch(() => null),
      ]);
      setRules(r || []);
      if (s) setLoySettings(s);
      setGroups(g || []);
      setReport(rep);
    } catch (err: any) {
      notify.error(err?.message || (ar ? 'تعذر تحميل بيانات الولاء' : 'Failed to load loyalty data'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadAll(); }, []);

  const saveRule = async () => {
    if (!ruleModal || saving) return;
    if (!ruleModal.name?.trim()) {
      notify.error(ar ? 'اكتب اسم القاعدة' : 'Enter rule name');
      return;
    }
    setSaving(true);
    try {
      if (ruleModal.id) {
        await api.loyalty.updateRule(ruleModal.id, ruleModal);
      } else {
        await api.loyalty.createRule(ruleModal);
      }
      notify.success(ar ? 'تم حفظ القاعدة' : 'Rule saved');
      setRuleModal(null);
      await loadAll();
    } catch (err: any) {
      notify.error(err?.message || (ar ? 'تعذر حفظ القاعدة' : 'Failed to save rule'));
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (r: LoyaltyRule) => {
    try {
      await api.loyalty.updateRule(r.id, { ...r, active: !r.active });
      await loadAll();
    } catch (err: any) {
      notify.error(err?.message || 'خطأ');
    }
  };

  const saveSettings = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await api.loyalty.updateSettings(loySettings);
      notify.success(ar ? 'تم حفظ إعدادات النقاط' : 'Settings saved');
      await loadAll();
    } catch (err: any) {
      notify.error(err?.message || 'خطأ في الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const saveGroup = async () => {
    if (!groupModal || !groupModal.name.trim() || saving) return;
    setSaving(true);
    try {
      await api.loyalty.saveGroup(groupModal);
      notify.success(ar ? 'تم حفظ المجموعة' : 'Group saved');
      setGroupModal(null);
      await loadAll();
    } catch (err: any) {
      notify.error(err?.message || 'خطأ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 font-cairo">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-surface p-6 rounded-3xl border border-cardAccent">
        <div>
          <h2 className="text-2xl font-black text-textPrimary flex items-center gap-2">
            <Gift className="text-primary" size={26} />
            {ar ? 'نظام الولاء والنقاط' : 'Loyalty & Points'}
          </h2>
          <p className="text-secondary text-sm font-bold mt-1">
            {ar ? 'قواعد الخصم التلقائي وإعدادات كسب واستبدال النقاط' : 'Automatic discount rules and points configuration'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {([
            ['rules', ar ? 'القواعد' : 'Rules', Sparkles],
            ['settings', ar ? 'إعدادات النقاط' : 'Settings', Settings2],
            ['groups', ar ? 'المجموعات' : 'Groups', Users],
            ['report', ar ? 'تقرير الولاء' : 'Report', BarChart3],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-4 py-2.5 rounded-xl text-sm font-black flex items-center gap-2 border transition-colors ${
                tab === id
                  ? 'bg-primary text-white border-primary'
                  : 'bg-background text-textPrimary border-cardAccent hover:border-primary/40'
              }`}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-surface p-12 rounded-3xl border border-cardAccent text-center text-secondary font-bold">
          {ar ? 'جاري التحميل...' : 'Loading...'}
        </div>
      ) : tab === 'rules' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {RULE_TEMPLATES.map((tpl, idx) => (
                <button
                  key={idx}
                  onClick={() => setRuleModal({ ...tpl.rule })}
                  className="px-3 py-2 rounded-xl bg-surface border border-cardAccent text-xs font-black text-textPrimary hover:border-primary transition-colors"
                >
                  + قالب: {tpl.label}
                </button>
              ))}
            </div>
            <Button
              variant="primary"
              onClick={() => setRuleModal({
                name: '', scopeType: 'all', scopeIds: [], conditionType: 'none', conditionValue: 0,
                rewardType: 'percent', rewardValue: 5, maxDiscount: 0, stackable: false, priority: 10, active: true,
              })}
            >
              <Plus size={16} /> {ar ? 'قاعدة جديدة' : 'New Rule'}
            </Button>
          </div>

          {rules.length === 0 ? (
            <div className="bg-surface p-12 rounded-3xl border border-cardAccent text-center text-secondary font-bold">
              {ar ? 'لا توجد قواعد ولاء بعد — ابدأ من قالب جاهز أو أضف قاعدة جديدة.' : 'No loyalty rules yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rules.map(r => (
                <div key={r.id} className="bg-surface p-5 rounded-3xl border border-cardAccent flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-black text-base text-textPrimary">{r.name}</h3>
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${r.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500'}`}>
                        {r.active ? (ar ? 'مفعّلة' : 'Active') : (ar ? 'متوقفة' : 'Paused')} · v{r.version || 1}
                      </span>
                    </div>
                    <p className="text-sm text-secondary font-bold mt-2">{describeRuleAr(r)}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setRuleModal({ ...r })}>{ar ? 'تعديل' : 'Edit'}</Button>
                    <Button variant="outline" onClick={() => void toggleRule(r)}>
                      {r.active ? <><PauseCircle size={15} /> {ar ? 'إيقاف' : 'Pause'}</> : <><CheckCircle2 size={15} /> {ar ? 'تفعيل' : 'Enable'}</>}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'settings' ? (
        <div className="bg-surface p-6 rounded-3xl border border-cardAccent max-w-2xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-black text-secondary">{ar ? 'كل كام جنيه = 1 نقطة' : 'EGP per 1 point'}</span>
              <Input type="number" value={loySettings.earnRate} onChange={e => setLoySettings({ ...loySettings, earnRate: Number(e.target.value) })} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-black text-secondary">{ar ? 'قيمة النقطة عند الاستبدال (ج.م)' : 'Point redeem value'}</span>
              <Input type="number" step="0.05" value={loySettings.pointValue} onChange={e => setLoySettings({ ...loySettings, pointValue: Number(e.target.value) })} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-black text-secondary">{ar ? 'أقل عدد نقاط للاستبدال' : 'Minimum redeem points'}</span>
              <Input type="number" value={loySettings.minRedeem} onChange={e => setLoySettings({ ...loySettings, minRedeem: Number(e.target.value) })} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-black text-secondary">{ar ? 'أقصى استبدال من الفاتورة (%)' : 'Max redeem % of invoice'}</span>
              <Input type="number" value={loySettings.maxRedeemPct} onChange={e => setLoySettings({ ...loySettings, maxRedeemPct: Number(e.target.value) })} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-black text-secondary">{ar ? 'انتهاء النقاط بعد (شهور، 0 = لا تنتهي)' : 'Expire after months (0=never)'}</span>
              <Input type="number" value={loySettings.expireMonths} onChange={e => setLoySettings({ ...loySettings, expireMonths: Number(e.target.value) })} />
            </label>
          </div>
          <Button variant="primary" disabled={saving} onClick={saveSettings}>
            {saving ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ الإعدادات' : 'Save Settings')}
          </Button>
        </div>
      ) : tab === 'groups' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setGroupModal({ name: '', customerIds: [] })}>
              <Plus size={16} /> {ar ? 'مجموعة جديدة' : 'New Group'}
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {groups.map(g => (
              <div key={g.id} className="bg-surface p-5 rounded-3xl border border-cardAccent flex items-center justify-between">
                <div>
                  <h3 className="font-black text-textPrimary">{g.name}</h3>
                  <p className="text-xs text-secondary font-bold">{g.customerIds.length} {ar ? 'عميل' : 'customers'}</p>
                </div>
                <Button variant="outline" onClick={() => setGroupModal({ ...g })}>{ar ? 'تعديل' : 'Edit'}</Button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface p-5 rounded-3xl border border-cardAccent">
              <p className="text-xs font-black text-secondary">{ar ? 'إجمالي خصومات الولاء' : 'Total Loyalty Discounts'}</p>
              <p className="text-2xl font-black text-primary mt-1">{Number(report?.totalLoyaltyDiscount || 0).toLocaleString()} {currency}</p>
            </div>
            <div className="bg-surface p-5 rounded-3xl border border-cardAccent">
              <p className="text-xs font-black text-secondary">{ar ? 'النقاط المكتسبة / المستبدلة' : 'Earned / Redeemed'}</p>
              <p className="text-2xl font-black text-emerald-500 mt-1">{report?.pointsEarnedTotal || 0} / {report?.pointsRedeemedTotal || 0}</p>
            </div>
            <div className="bg-surface p-5 rounded-3xl border border-cardAccent">
              <p className="text-xs font-black text-secondary">{ar ? 'قيمة النقاط على المحل (الالتزام)' : 'Outstanding Points Liability'}</p>
              <p className="text-2xl font-black text-amber-500 mt-1">{Number(report?.outstandingLiability || 0).toLocaleString()} {currency}</p>
            </div>
            <div className="bg-surface p-5 rounded-3xl border border-cardAccent">
              <p className="text-xs font-black text-secondary">{ar ? 'فواتير بفرق ولاء (أوفلاين)' : 'Offline Loyalty Mismatches'}</p>
              <p className="text-2xl font-black text-red-500 mt-1">{report?.mismatchCount || 0}</p>
            </div>
          </div>
        </div>
      )}

      {ruleModal && (
        <Modal isOpen onClose={() => !saving && setRuleModal(null)}>
          <Modal.Header title={ruleModal.id ? (ar ? 'تعديل قاعدة ولاء (نسخة جديدة)' : 'Edit Rule (New Version)') : (ar ? 'قاعدة ولاء جديدة' : 'New Loyalty Rule')} />
          <Modal.Body>
            <div className="space-y-3">
              <Input placeholder={ar ? 'اسم القاعدة' : 'Rule name'} value={ruleModal.name || ''} onChange={e => setRuleModal({ ...ruleModal, name: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <select className="bg-background border border-cardAccent rounded-xl px-3 py-2 text-sm font-bold text-textPrimary" value={ruleModal.scopeType || 'all'} onChange={e => setRuleModal({ ...ruleModal, scopeType: e.target.value as any })}>
                  <option value="all">{ar ? 'كل العملاء' : 'All customers'}</option>
                  <option value="customers">{ar ? 'عملاء محددين' : 'Specific customers'}</option>
                  <option value="groups">{ar ? 'مجموعة عملاء' : 'Customer group'}</option>
                </select>
                <select className="bg-background border border-cardAccent rounded-xl px-3 py-2 text-sm font-bold text-textPrimary" value={ruleModal.conditionType || 'none'} onChange={e => setRuleModal({ ...ruleModal, conditionType: e.target.value as any })}>
                  <option value="none">{ar ? 'بدون شرط' : 'No condition'}</option>
                  <option value="min_orders">{ar ? 'من الطلب رقم N' : 'Min orders'}</option>
                  <option value="every_nth">{ar ? 'كل طلب رقم N' : 'Every Nth order'}</option>
                  <option value="min_spent">{ar ? 'بعد إجمالي صرف' : 'Min total spent'}</option>
                  <option value="min_invoice">{ar ? 'فاتورة أكبر من' : 'Min invoice'}</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Input type="number" placeholder={ar ? 'قيمة الشرط' : 'Cond value'} value={ruleModal.conditionValue ?? 0} onChange={e => setRuleModal({ ...ruleModal, conditionValue: Number(e.target.value) })} />
                <select className="bg-background border border-cardAccent rounded-xl px-3 py-2 text-sm font-bold text-textPrimary" value={ruleModal.rewardType || 'percent'} onChange={e => setRuleModal({ ...ruleModal, rewardType: e.target.value as any })}>
                  <option value="percent">{ar ? 'خصم %' : 'Percent %'}</option>
                  <option value="fixed">{ar ? 'خصم ثابت' : 'Fixed EGP'}</option>
                  <option value="bonus_points">{ar ? 'نقاط إضافية' : 'Bonus pts'}</option>
                  <option value="multiplier">{ar ? 'مضاعف نقاط' : 'Multiplier'}</option>
                </select>
                <Input type="number" placeholder={ar ? 'قيمة المكافأة' : 'Reward'} value={ruleModal.rewardValue ?? 5} onChange={e => setRuleModal({ ...ruleModal, rewardValue: Number(e.target.value) })} />
              </div>
              <p className="text-xs font-bold text-primary bg-primary/10 px-3 py-2 rounded-xl">
                {describeRuleAr(ruleModal as LoyaltyRule)}
              </p>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-2 w-full">
              <Button variant="outline" disabled={saving} onClick={() => setRuleModal(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
              <Button variant="primary" disabled={saving} onClick={saveRule}>{ar ? 'حفظ' : 'Save'}</Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {groupModal && (
        <Modal isOpen onClose={() => !saving && setGroupModal(null)}>
          <Modal.Header title={ar ? 'مجموعة عملاء' : 'Customer Group'} />
          <Modal.Body>
            <div className="space-y-3">
              <Input placeholder={ar ? 'اسم المجموعة (مثلاً VIP)' : 'Group name'} value={groupModal.name} onChange={e => setGroupModal({ ...groupModal, name: e.target.value })} />
              <div className="max-h-56 overflow-y-auto space-y-1">
                {customers.map(c => {
                  const checked = groupModal.customerIds.includes(c.id);
                  return (
                    <label key={c.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-background border border-cardAccent cursor-pointer text-sm font-bold">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setGroupModal({
                          ...groupModal,
                          customerIds: checked ? groupModal.customerIds.filter(id => id !== c.id) : [...groupModal.customerIds, c.id],
                        })}
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-2 w-full">
              <Button variant="outline" disabled={saving} onClick={() => setGroupModal(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
              <Button variant="primary" disabled={saving} onClick={saveGroup}>{ar ? 'حفظ' : 'Save'}</Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}
    </div>
  );
};

export default Loyalty;
