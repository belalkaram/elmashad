import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { moduleIcon } from '../../components/moduleIcons';
import { effectiveFeatures, MODULES, storeState } from '../../core/modules.mjs';
import { platformApi } from '../../services/platformApi';
import { btn, card, formatDate, Heading, LoadState, useLoad, useT } from './ui';

const Overview: React.FC = () => {
  const { t, ar, name } = useT();
  const { data, error, reload } = useLoad(platformApi.overview);
  const features = useMemo(() => effectiveFeatures(data?.config), [data]);
  if (!data) return <LoadState error={error} onRetry={reload} />;

  const state = storeState(data.config);
  const on = MODULES.filter(m => features.has(`module:${m.id}`)).length;
  const status = !state.open
    ? { label: state.reason === 'trial_expired' ? t('التجربة انتهت', 'Trial ended') : t('موقوف', 'Suspended'), cls: 'text-red-400' }
    : data.config.status === 'trial'
      ? { label: t('فترة تجريبية', 'Trial'), cls: 'text-orange-400' }
      : { label: t('شغال', 'Active'), cls: 'text-accentGreen' };
  const { live, usage } = data;

  const now = [
    { label: t('ورديات مفتوحة', 'Open shifts'), value: live.openShifts },
    { label: t('جلسات بلايستيشن شغالة', 'Running PlayStation sessions'), value: live.playstation },
    { label: t('جلسات بينج شغالة', 'Running billiard sessions'), value: live.billiard },
    { label: t('طلبات QR مستنية', 'Waiting QR orders'), value: live.pendingQr },
  ];
  const totals = [
    { label: t('فواتير', 'Invoices'), value: usage.orders },
    { label: t('أصناف', 'Menu items'), value: usage.menu_items },
    { label: t('عملاء', 'Customers'), value: usage.customers },
    { label: t('موردين', 'Suppliers'), value: usage.suppliers },
    { label: t('خامات المخزن', 'Stock items'), value: usage.inventory_items },
    { label: t('موظفين', 'Employees'), value: usage.employees },
    { label: t('طاولات', 'Tables'), value: usage.tables },
    { label: t('أجهزة ترفيه', 'Gaming devices'), value: usage.gaming_devices },
  ];

  return (
    <>
      <Heading title={data.store.nameAr || t('المحل', 'Store')} hint={t('حالة المحل والأقسام الشغالة دلوقتي', 'Store status and active modules right now')}>
        <button className={btn} onClick={reload}>{t('تحديث', 'Refresh')}</button>
      </Heading>

      <div className="grid sm:grid-cols-2 gap-4">
        <Link to="/super-admin/store" className={`${card} hover:border-primary/50`}>
          <p className="text-xs text-secondary font-bold">{t('حالة المحل', 'Store status')}</p>
          <p className={`text-3xl font-black mt-1 ${status.cls}`}>{status.label}</p>
          {data.config.status === 'trial' && <p className="text-xs text-secondary font-bold mt-1">{t('حتى', 'Until')} {formatDate(data.config.trialEndsAt, ar)}</p>}
        </Link>
        <Link to="/super-admin/modules" className={`${card} hover:border-primary/50`}>
          <p className="text-xs text-secondary font-bold">{t('الأقسام المفعّلة', 'Enabled modules')}</p>
          <p className="text-3xl font-black mt-1">{on} <span className="text-base text-secondary">{t('من', 'of')} {MODULES.length}</span></p>
        </Link>
      </div>

      <section className={card}>
        <h2 className="font-black mb-4">{t('شغال دلوقتي', 'Happening now')}</h2>
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {now.map(x => <div key={x.label}><dd className="text-2xl font-black">{x.value}</dd><dt className="text-xs text-secondary font-bold">{x.label}</dt></div>)}
        </dl>
      </section>

      <section className={card}>
        <h2 className="font-black mb-4">{t('البيانات المسجلة', 'Stored data')}</h2>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {totals.map(x => <div key={x.label}><dd className="text-xl font-black">{x.value}</dd><dt className="text-xs text-secondary font-bold">{x.label}</dt></div>)}
        </dl>
      </section>

      <section className={card}>
        <h2 className="font-black mb-4">{t('الأقسام', 'Modules')}</h2>
        <ul className="flex flex-wrap gap-2">
          {MODULES.map(m => {
            const Icon = moduleIcon(m.icon);
            const active = features.has(`module:${m.id}`);
            return (
              <li key={m.id} className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold ${active ? 'border-primary/30 bg-primary/10 text-primary' : 'border-cardAccent text-secondary'}`}>
                <Icon size={14} /> {name(m)} {!active && <span>({t('مقفول', 'off')})</span>}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
};

export default Overview;
