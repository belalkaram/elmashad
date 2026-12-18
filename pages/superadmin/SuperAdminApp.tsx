// Super admin console (/#/super-admin): its own login and session, separate from the cafe's users.
import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { Activity, KeyRound, LayoutDashboard, ListOrdered, LogOut, Menu as MenuIcon, RefreshCw, ShieldCheck, Store, ToggleRight, X } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { useLanguage } from '../../context/LanguageContext';
import { platformApi, PlatformError, type SuperAdmin } from '../../services/platformApi';
import { useToastStore } from '../../store/toastStore';
import { btn, errorFields, errorText, Field, FormError, inputCls, primaryBtn, useT } from './ui';
import Overview from './Overview';
import ModulesPage from './ModulesPage';
import SidebarPage from './SidebarPage';
import StorePage from './StorePage';
import AdminsPage from './AdminsPage';
import AuditPage from './AuditPage';

type Auth = { kind: 'loading' } | { kind: 'out' } | { kind: 'error'; message: string } | { kind: 'in'; admin: SuperAdmin };

const SuperAdminApp: React.FC = () => {
  const { t } = useT();
  const { dir, language, setLanguage } = useLanguage();
  const [auth, setAuth] = useState<Auth>({ kind: 'loading' });
  const [menuOpen, setMenuOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const check = useCallback(async () => {
    setAuth({ kind: 'loading' });
    try {
      setAuth({ kind: 'in', admin: await platformApi.me() });
    } catch (e) {
      setAuth(e instanceof PlatformError && e.status === 401 ? { kind: 'out' } : { kind: 'error', message: errorText(e) });
    }
  }, []);
  useEffect(() => { void check(); }, [check]);

  if (auth.kind === 'loading') return <Centered><RefreshCw className="animate-spin text-primary" /></Centered>;
  if (auth.kind === 'error') {
    return (
      <Centered>
        <div role="alert" className="text-center space-y-4">
          <p className="font-black">{auth.message}</p>
          <button className={primaryBtn} onClick={check}>{t('إعادة المحاولة', 'Retry')}</button>
        </div>
      </Centered>
    );
  }
  if (auth.kind === 'out') return <SignIn onDone={admin => setAuth({ kind: 'in', admin })} />;

  const logout = async () => {
    try { await platformApi.logout(); } finally { setAuth({ kind: 'out' }); }
  };
  const links = [
    { to: '/super-admin', end: true, label: t('نظرة عامة', 'Overview'), icon: LayoutDashboard },
    { to: '/super-admin/modules', label: t('الأقسام والموديولز', 'Modules'), icon: ToggleRight },
    { to: '/super-admin/sidebar', label: t('القائمة والأسماء', 'Menu & names'), icon: ListOrdered },
    { to: '/super-admin/store', label: t('المحل والاشتراك', 'Store & subscription'), icon: Store },
    { to: '/super-admin/admins', label: t('المشرفين', 'Super admins'), icon: ShieldCheck },
    { to: '/super-admin/audit', label: t('سجل التغييرات', 'Change log'), icon: Activity },
  ];
  const sideBtn = 'flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-bold text-sm text-secondary hover:text-textPrimary hover:bg-cardAccent w-full';

  return (
    <div dir={dir} className="h-screen bg-background text-textPrimary font-cairo flex flex-col md:flex-row overflow-hidden">
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-surface border-b border-cardAccent">
        <p className="font-black text-primary">{t('إدارة النظام', 'System admin')}</p>
        <button className={btn} aria-label={t('القائمة', 'Menu')} onClick={() => setMenuOpen(true)}><MenuIcon size={18} /></button>
      </header>
      {menuOpen && <div className="fixed inset-0 bg-black/50 z-40 md:hidden" onClick={() => setMenuOpen(false)} />}
      <aside className={`${menuOpen ? 'fixed inset-y-0 start-0 z-50 flex' : 'hidden'} md:flex w-64 shrink-0 bg-surface border-e border-cardAccent p-4 flex-col gap-1`}>
        <div className="mb-4 flex items-start justify-between">
          <div className="min-w-0">
            <p className="font-black text-primary text-lg">{t('إدارة النظام', 'System admin')}</p>
            <p className="text-xs text-secondary font-bold truncate">{auth.admin.name}</p>
          </div>
          <button className="md:hidden p-1 text-secondary" aria-label={t('إغلاق', 'Close')} onClick={() => setMenuOpen(false)}><X size={18} /></button>
        </div>
        {links.map(l => (
          <NavLink key={l.to} to={l.to} end={l.end} onClick={() => setMenuOpen(false)}
            className={({ isActive }) => `flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-bold text-sm ${isActive ? 'bg-primary/10 text-primary' : 'text-secondary hover:text-textPrimary hover:bg-cardAccent'}`}>
            <l.icon size={17} /> {l.label}
          </NavLink>
        ))}
        <div className="mt-auto pt-3 border-t border-cardAccent space-y-1">
          <button className={sideBtn} onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}>{language === 'ar' ? 'English' : 'العربية'}</button>
          <button className={sideBtn} onClick={() => setChangingPassword(true)}><KeyRound size={17} /> {t('تغيير كلمة المرور', 'Change password')}</button>
          <button className={`${sideBtn} text-red-400`} onClick={logout}><LogOut size={17} /> {t('خروج', 'Sign out')}</button>
        </div>
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto p-4 md:p-6">
        <div className="max-w-6xl mx-auto space-y-5">
          <Routes>
            <Route index element={<Overview />} />
            <Route path="modules" element={<ModulesPage />} />
            <Route path="sidebar" element={<SidebarPage />} />
            <Route path="store" element={<StorePage />} />
            <Route path="admins" element={<AdminsPage myEmail={auth.admin.email} />} />
            <Route path="audit" element={<AuditPage />} />
            <Route path="*" element={<Navigate to="/super-admin" replace />} />
          </Routes>
        </div>
      </main>
      {changingPassword && <PasswordDialog onClose={() => setChangingPassword(false)} />}
    </div>
  );
};

const Centered: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { dir } = useLanguage();
  return <div dir={dir} className="min-h-screen bg-background text-textPrimary font-cairo flex items-center justify-center p-4">{children}</div>;
};

const SignIn: React.FC<{ onDone: (admin: SuperAdmin) => void }> = ({ onDone }) => {
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { onDone(await platformApi.login(email, password)); } catch (err) { setErrors(errorFields(err)); setBusy(false); }
  };
  return (
    <Centered>
      <form onSubmit={submit} className="w-full max-w-sm bg-surface border border-cardAccent rounded-2xl p-7 space-y-4">
        <div className="text-center mb-2">
          <ShieldCheck className="mx-auto text-primary" size={38} />
          <h1 className="text-xl font-black mt-3">{t('دخول إدارة النظام', 'System admin sign in')}</h1>
          <p className="text-xs text-secondary font-bold mt-1">{t('لمسؤول النظام فقط، مش لموظفين الكافيه', 'For the system administrator, not cafe staff')}</p>
        </div>
        <FormError errors={errors} />
        <Field id="sa-email" label={t('البريد الإلكتروني', 'Email')}>
          <input id="sa-email" type="email" dir="ltr" required autoComplete="username" className={inputCls} value={email} onChange={e => setEmail(e.target.value)} />
        </Field>
        <Field id="sa-password" label={t('كلمة المرور', 'Password')}>
          <input id="sa-password" type="password" dir="ltr" required autoComplete="current-password" className={inputCls} value={password} onChange={e => setPassword(e.target.value)} />
        </Field>
        <button disabled={busy} className={`${primaryBtn} w-full`}>{busy ? t('جاري الدخول...', 'Signing in...') : t('دخول', 'Sign in')}</button>
        <Link to="/login" className="block text-center text-xs text-secondary font-bold">{t('دخول موظفين الكافيه', 'Cafe staff sign in')}</Link>
      </form>
    </Centered>
  );
};

const PasswordDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useT();
  const addToast = useToastStore(s => s.addToast);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await platformApi.changePassword(current, next);
      addToast(t('تم تغيير كلمة المرور', 'Password changed'));
      onClose();
    } catch (err) { setErrors(errorFields(err)); setBusy(false); }
  };
  return (
    <Modal isOpen onClose={onClose}>
      <Modal.Header title={t('تغيير كلمة المرور', 'Change password')} subtitle={t('هتخرج من كل الأجهزة التانية', 'Your other devices will be signed out')} />
      <Modal.Body>
        <form id="sa-pw" onSubmit={submit} className="space-y-4">
          <FormError errors={errors} />
          <Field id="pw-current" label={t('الحالية', 'Current')} error={errors.current}>
            <input id="pw-current" type="password" dir="ltr" autoComplete="current-password" className={inputCls} value={current} onChange={e => setCurrent(e.target.value)} />
          </Field>
          <Field id="pw-next" label={t('الجديدة', 'New')} error={errors.next} hint={t('8 أحرف على الأقل', 'At least 8 characters')}>
            <input id="pw-next" type="password" dir="ltr" autoComplete="new-password" className={inputCls} value={next} onChange={e => setNext(e.target.value)} />
          </Field>
        </form>
      </Modal.Body>
      <Modal.Footer><button form="sa-pw" disabled={busy} className={`${primaryBtn} w-full`}>{t('تغيير كلمة المرور', 'Change password')}</button></Modal.Footer>
    </Modal>
  );
};

export default SuperAdminApp;
