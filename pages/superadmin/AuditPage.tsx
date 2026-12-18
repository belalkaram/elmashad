import React from 'react';
import { labelOf, type FeatureChange } from '../../core/modules.mjs';
import { platformApi, type AuditRow } from '../../services/platformApi';
import { btn, card, formatDate, Heading, LoadState, useLoad, useT } from './ui';

const AuditPage: React.FC = () => {
  const { t, ar } = useT();
  const { data, error, reload } = useLoad(platformApi.audit);
  if (!data) return <LoadState error={error} onRetry={reload} />;

  const titles: Record<string, string> = {
    login: t('تسجيل دخول', 'Signed in'),
    'password.change': t('غيّر كلمة المرور', 'Changed password'),
    'features.update': t('عدّل الأقسام', 'Changed modules'),
    'layout.update': t('عدّل القائمة والأسماء', 'Changed menu and names'),
    'status.update': t('غيّر حالة المحل', 'Changed store status'),
    'store.update': t('عدّل بيانات المحل', 'Changed store details'),
    'backup.download': t('نزّل نسخة احتياطية', 'Downloaded a backup'),
    'admin.create': t('ضاف مشرف', 'Added a super admin'),
    'admin.enable': t('فعّل مشرف', 'Enabled a super admin'),
    'admin.disable': t('أوقف مشرف', 'Disabled a super admin'),
  };
  const statuses: Record<string, string> = { active: t('شغال', 'Active'), trial: t('فترة تجريبية', 'Trial'), suspended: t('موقوف', 'Suspended') };
  const detail = (r: AuditRow) => {
    if (r.action === 'features.update') {
      return (r.details.changes as FeatureChange[])
        .map(c => `${labelOf(c.key, ar ? 'ar' : 'en')}: ${c.enabled === null ? t('افتراضي', 'default') : c.enabled ? t('مفتوح', 'on') : t('مقفول', 'off')}`).join(ar ? '، ' : ', ');
    }
    if (r.action === 'status.update') return statuses[r.details.status] ?? '';
    if (r.action === 'store.update' && r.details.passwordChanged) return t('مع تغيير كلمة مرور المدير', 'including the manager password');
    return r.details.email ?? '';
  };

  return (
    <>
      <Heading title={t('سجل التغييرات', 'Change log')} hint={t('آخر 200 عملية عملها المشرفين', 'The last 200 super admin actions')}>
        <button className={btn} onClick={reload}>{t('تحديث', 'Refresh')}</button>
      </Heading>
      <ul className={`${card} !p-0 divide-y divide-cardAccent`}>
        {data.map(r => (
          <li key={r.id} className="p-4 flex flex-wrap justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-bold">{r.adminName}: {titles[r.action] ?? r.action}</p>
              {detail(r) && <p className="text-xs text-secondary font-bold mt-0.5 break-words">{detail(r)}</p>}
            </div>
            <time className="text-xs text-secondary font-bold" dateTime={r.createdAt}>{formatDate(r.createdAt, ar)}</time>
          </li>
        ))}
        {!data.length && <li className="p-8 text-center text-secondary font-bold">{t('مفيش تغييرات لسه', 'No changes yet')}</li>}
      </ul>
    </>
  );
};

export default AuditPage;
