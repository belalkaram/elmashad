// Small shared pieces for the super admin screens.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { PlatformError } from '../../services/platformApi';

export const card = 'bg-surface border border-cardAccent rounded-2xl p-5';
export const inputCls = 'w-full px-3 py-2.5 bg-background border border-cardAccent rounded-xl text-textPrimary font-bold text-sm';

export const PasswordInput: React.FC<Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>> = ({ className, ...props }) => {
  const [visible, setVisible] = useState(false);
  const { t } = useT();
  return (
    <div className="relative" dir="ltr">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        dir="ltr"
        className={`${className || inputCls} pr-10`}
      />
      <button
        type="button"
        onClick={() => setVisible(v => !v)}
        aria-label={visible ? t('إخفاء كلمة المرور', 'Hide password') : t('إظهار كلمة المرور', 'Show password')}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-secondary hover:text-textPrimary transition-colors"
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
};
export const btn = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black border border-cardAccent text-secondary hover:text-textPrimary disabled:opacity-50';
export const primaryBtn = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black bg-primary text-[#FFF8F0] disabled:opacity-50';

/** Picks the Arabic or English text for the current language. */
export const useT = () => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  return { ar, t: (a: string, e: string) => (ar ? a : e), name: (x: { labelAr: string; labelEn: string }) => (ar ? x.labelAr : x.labelEn) };
};

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'حدث خطأ غير متوقع');
export const errorFields = (e: unknown): Record<string, string> =>
  e instanceof PlatformError && Object.keys(e.fields).length ? e.fields : { _: errorText(e) };

export const formatDate = (iso: string | null, ar: boolean) =>
  iso ? new Date(iso).toLocaleString(ar ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export function useLoad<T>(load: () => Promise<T>) {
  const loader = useRef(load);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      setData(await loader.current());
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, setData, error, reload };
}

export const LoadState: React.FC<{ error: string; onRetry: () => void }> = ({ error, onRetry }) => {
  const { t } = useT();
  return error ? (
    <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-2xl p-5 text-red-400 font-bold flex items-center justify-between gap-3">
      {error}<button className={btn} onClick={onRetry}>{t('إعادة المحاولة', 'Retry')}</button>
    </div>
  ) : <div className="py-16 flex justify-center"><RefreshCw className="animate-spin text-primary" /></div>;
};

export const Heading: React.FC<{ title: string; hint: string; children?: React.ReactNode }> = ({ title, hint, children }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h1 className="text-2xl font-black">{title}</h1>
      <p className="text-sm text-secondary font-bold mt-1">{hint}</p>
    </div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </div>
);

export const Field: React.FC<{ id: string; label: string; error?: string; hint?: string; children: React.ReactNode }> = ({ id, label, error, hint, children }) => (
  <div>
    <label htmlFor={id} className="text-xs font-black text-secondary block mb-1.5">{label}</label>
    {children}
    {error ? <p role="alert" className="text-xs font-bold text-red-400 mt-1">{error}</p> : hint && <p className="text-xs text-secondary mt-1">{hint}</p>}
  </div>
);

export const FormError: React.FC<{ errors: Record<string, string> }> = ({ errors }) =>
  errors._ ? <p role="alert" className="text-sm font-bold text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl p-3">{errors._}</p> : null;

export const Switch: React.FC<{ checked: boolean; disabled?: boolean; label: string; onChange: (next: boolean) => void }> = ({ checked, disabled, label, onChange }) => (
  <button
    type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} dir="ltr"
    onClick={() => onChange(!checked)}
    className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${checked ? 'bg-primary' : 'bg-[#77757f]'}`}
  >
    <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
  </button>
);
