import { DatePicker } from '../../components/ui/filters/DatePicker';
// Store status (active / trial / suspended), profile, owner login and backup.
import React, { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useFeatures } from '../../context/FeaturesContext';
import type { StoreStatus } from '../../core/modules.mjs';
import { platformApi, type Overview } from '../../services/platformApi';
import { useToastStore } from '../../store/toastStore';
import { todayKey } from '../../utils/dateRange';
import { offerFile } from '../../utils/files';
import { btn, card, errorFields, Field, FormError, Heading, inputCls, LoadState, PasswordInput, primaryBtn, useLoad, useT } from './ui';

const StorePage: React.FC = () => {
  const { t } = useT();
  const { data, setData, error, reload } = useLoad(platformApi.overview);
  if (!data) return <LoadState error={error} onRetry={reload} />;
  return (
    <>
      <Heading title={t('المحل والاشتراك', 'Store & subscription')} hint={t('تشغيل أو إيقاف المحل، وبياناته، وحساب صاحبه', 'Run or suspend the store, its details and the owner account')} />
      <StatusCard data={data} onSaved={setData} reload={reload} />
      <ProfileCard data={data} reload={reload} />
      <section className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="font-black">{t('نسخة احتياطية', 'Backup')}</h2>
          <p className="text-xs text-secondary font-bold mt-1">{t('ملف فيه كل بيانات المحل، ومن ضمنها كلمات مرور الموظفين. احفظه في مكان آمن.', 'A file with all store data, including staff passwords. Keep it somewhere safe.')}</p>
        </div>
        <BackupButton />
      </section>
    </>
  );
};

const BackupButton: React.FC = () => {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const data = await platformApi.backup();
      offerFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${t('نسخة احتياطية', 'Backup')} - Terrea POS - ${todayKey()}.json`);
    } catch (err: any) {
      useToastStore.getState().addToast(err?.message || t('تعذر تنزيل النسخة', 'Could not download the backup'), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className={btn} disabled={busy} onClick={() => void download()}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {t('تنزيل النسخة', 'Download backup')}
    </button>
  );
};

/** ISO → value for <input type="date"> in local time. */
const toDateInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const StatusCard: React.FC<{ data: Overview; onSaved: (d: Overview) => void; reload: () => Promise<void> }> = ({ data, onSaved, reload }) => {
  const { t } = useT();
  const addToast = useToastStore(s => s.addToast);
  const { refresh } = useFeatures();
  const [status, setStatus] = useState<StoreStatus>(data.config.status);
  const [message, setMessage] = useState(data.config.statusMessage);
  const [trialEnd, setTrialEnd] = useState(toDateInput(data.config.trialEndsAt));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const options: { id: StoreStatus; label: string; hint: string }[] = [
    { id: 'active', label: t('شغال', 'Active'), hint: t('المحل بيشتغل من غير حد زمني', 'The store runs with no time limit') },
    { id: 'trial', label: t('فترة تجريبية', 'Trial'), hint: t('بيقف لوحده بعد تاريخ النهاية', 'Stops by itself after the end date') },
    { id: 'suspended', label: t('موقوف', 'Suspended'), hint: t('محدش يقدر يدخل، والبيانات محفوظة', 'Nobody can work; data is kept') },
  ];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const saved = await platformApi.saveStatus(data.version, {
        status, statusMessage: message,
        trialEndsAt: status === 'trial' && trialEnd ? new Date(`${trialEnd}T23:59:59`).toISOString() : null,
      });
      onSaved({ ...data, ...saved });
      await refresh();
      addToast(t('اتحفظت حالة المحل', 'Store status saved'));
    } catch (err) {
      setErrors(errorFields(err));
      void reload();
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <h2 className="font-black">{t('حالة المحل', 'Store status')}</h2>
      <FormError errors={errors} />
      <div role="radiogroup" aria-label={t('حالة المحل', 'Store status')} className="grid sm:grid-cols-3 gap-3">
        {options.map(o => (
          <label key={o.id} className={`rounded-xl border p-4 cursor-pointer ${status === o.id ? 'border-primary bg-primary/10' : 'border-cardAccent'}`}>
            <span className="flex items-center gap-2 font-black text-sm"><input type="radio" name="status" className="accent-primary" checked={status === o.id} onChange={() => setStatus(o.id)} /> {o.label}</span>
            <span className="block text-xs text-secondary font-bold mt-1">{o.hint}</span>
          </label>
        ))}
      </div>
      {status === 'trial' && (
        <Field id="st-end" label={t('آخر يوم في التجربة', 'Last trial day')} error={errors.trialEndsAt}>
          <DatePicker value={trialEnd} onChange={(v: string) => setTrialEnd(v)} allowClear={false} className="w-full sm:w-60" />
        </Field>
      )}
      {status !== 'active' && (
        <Field id="st-msg" label={t('رسالة تظهر للمحل وقت الإيقاف (اختياري)', 'Message shown while stopped (optional)')}>
          <input id="st-msg" maxLength={200} className={inputCls} value={message} onChange={e => setMessage(e.target.value)} />
        </Field>
      )}
      <button className={primaryBtn} disabled={busy}>{t('حفظ الحالة', 'Save status')}</button>
    </form>
  );
};

const ProfileCard: React.FC<{ data: Overview; reload: () => Promise<void> }> = ({ data, reload }) => {
  const { t } = useT();
  const addToast = useToastStore(s => s.addToast);
  const [f, setF] = useState({ ...data.store, ownerPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF({ ...data.store, ownerPassword: '' }); }, [data.store]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await platformApi.saveStore(f);
      addToast(t('اتحفظت بيانات المحل', 'Store details saved'));
      await reload();
    } catch (err) { setErrors(errorFields(err)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <h2 className="font-black">{t('بيانات المحل وحساب المدير', 'Store details and manager account')}</h2>
      <FormError errors={errors} />
      <div className="grid sm:grid-cols-2 gap-4">
        <Field id="sp-ar" label={t('اسم المحل بالعربي', 'Store name (Arabic)')} error={errors.nameAr}><input id="sp-ar" className={inputCls} value={f.nameAr} onChange={set('nameAr')} /></Field>
        <Field id="sp-en" label={t('اسم المحل بالإنجليزي', 'Store name (English)')}><input id="sp-en" dir="ltr" className={inputCls} value={f.nameEn} onChange={set('nameEn')} /></Field>
        <Field id="sp-br" label={t('الفرع', 'Branch')}><input id="sp-br" className={inputCls} value={f.branchNameAr} onChange={set('branchNameAr')} /></Field>
        <Field id="sp-ph" label={t('التليفون', 'Phone')}><input id="sp-ph" dir="ltr" className={inputCls} value={f.phone} onChange={set('phone')} /></Field>
        <Field id="sp-us" label={t('اسم مستخدم مدير المحل', 'Manager username')} error={errors.ownerUsername}><input id="sp-us" dir="ltr" autoComplete="off" className={inputCls} value={f.ownerUsername} onChange={set('ownerUsername')} /></Field>
        <Field id="sp-pw" label={t('كلمة مرور جديدة للمدير', 'New manager password')} error={errors.ownerPassword} hint={t('سيبها فاضية لو مش عايز تغيّرها', 'Leave empty to keep the current one')}><PasswordInput id="sp-pw" autoComplete="new-password" value={f.ownerPassword} onChange={set('ownerPassword')} /></Field>
      </div>
      <button className={primaryBtn} disabled={busy}>{t('حفظ البيانات', 'Save details')}</button>
    </form>
  );
};

export default StorePage;
