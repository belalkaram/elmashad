import { confirmAsync } from '../../store/confirmStore';
import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { platformApi, type AdminRow } from '../../services/platformApi';
import { useToastStore } from '../../store/toastStore';
import { btn, card, errorFields, errorText, Field, FormError, formatDate, Heading, inputCls, LoadState, primaryBtn, useLoad, useT } from './ui';

const AdminsPage: React.FC<{ myEmail: string }> = ({ myEmail }) => {
  const { t, ar } = useT();
  const addToast = useToastStore(s => s.addToast);
  const { data, error, reload } = useLoad(platformApi.admins);
  const [adding, setAdding] = useState(false);
  if (!data) return <LoadState error={error} onRetry={reload} />;

  const toggle = async (a: AdminRow) => {
    if (a.isActive && !await confirmAsync(t(`إيقاف ${a.name}؟ هيخرج من كل الأجهزة فورًا.`, `Disable ${a.name}? They will be signed out everywhere.`))) return;
    try {
      await platformApi.setAdminActive(a.id, !a.isActive);
      await reload();
    } catch (e) { addToast(errorText(e), 'error'); }
  };

  return (
    <>
      <Heading title={t('المشرفين', 'Super admins')} hint={t('ليهم تحكم كامل في المحل. ضيف بس اللي بتثق فيه.', 'They fully control the store. Add only people you trust.')}>
        <button className={primaryBtn} onClick={() => setAdding(true)}><Plus size={16} /> {t('مشرف جديد', 'New super admin')}</button>
      </Heading>
      <ul className={`${card} !p-0 divide-y divide-cardAccent`}>
        {data.map(a => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="flex-1 min-w-[180px]">
              <p className="font-black text-sm">{a.name}</p>
              <p className="text-xs text-secondary" dir="ltr" style={{ textAlign: ar ? 'right' : 'left' }}>{a.email}</p>
            </div>
            <p className="text-xs text-secondary font-bold">{t('آخر دخول:', 'Last sign in:')} {formatDate(a.lastLoginAt, ar)}</p>
            <span className={`text-xs font-black ${a.isActive ? 'text-accentGreen' : 'text-red-400'}`}>
              {a.isActive ? t('نشط', 'Active') : t('موقوف', 'Disabled')}{a.locked && ` · ${t('مقفول مؤقتًا', 'temporarily locked')}`}
            </span>
            {a.email === myEmail ? <span className="text-xs text-secondary font-bold">{t('أنت', 'You')}</span>
              : <button className={btn} onClick={() => toggle(a)}>{a.isActive ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}</button>}
          </li>
        ))}
      </ul>
      {adding && <AddDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload(); }} />}
    </>
  );
};

const AddDialog: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const { t } = useT();
  const addToast = useToastStore(s => s.addToast);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await platformApi.addAdmin(f);
      addToast(t('اتضاف المشرف', 'Super admin added'));
      onSaved();
    } catch (err) { setErrors(errorFields(err)); setBusy(false); }
  };
  return (
    <Modal isOpen onClose={onClose}>
      <Modal.Header title={t('مشرف جديد', 'New super admin')} />
      <Modal.Body>
        <form id="add-admin" noValidate onSubmit={submit} className="space-y-4">
          <FormError errors={errors} />
          <Field id="aa-name" label={t('الاسم', 'Name')} error={errors.name}><input id="aa-name" className={inputCls} value={f.name} onChange={set('name')} /></Field>
          <Field id="aa-email" label={t('البريد الإلكتروني', 'Email')} error={errors.email}><input id="aa-email" type="email" dir="ltr" className={inputCls} value={f.email} onChange={set('email')} /></Field>
          <Field id="aa-pw" label={t('كلمة المرور', 'Password')} error={errors.password} hint={t('8 أحرف على الأقل', 'At least 8 characters')}><input id="aa-pw" type="password" dir="ltr" autoComplete="new-password" className={inputCls} value={f.password} onChange={set('password')} /></Field>
        </form>
      </Modal.Body>
      <Modal.Footer><button form="add-admin" disabled={busy} className={`${primaryBtn} w-full`}>{t('إضافة المشرف', 'Add super admin')}</button></Modal.Footer>
    </Modal>
  );
};

export default AdminsPage;
