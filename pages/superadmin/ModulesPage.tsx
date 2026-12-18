// Switch modules, pages and POS capabilities on or off. Nothing is saved until the review panel is confirmed.
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Ban, ChevronDown, Link2, Lock, Search } from 'lucide-react';
import { moduleIcon } from '../../components/moduleIcons';
import {
  analyzeChanges, effectiveFeatures, labelOf, MODULES, PAGES, presetChanges, PRESETS,
  type FeatureChange, type ImpactItem, type ModuleDef,
} from '../../core/modules.mjs';
import { useFeatures } from '../../context/FeaturesContext';
import { platformApi, PlatformError, type Overview } from '../../services/platformApi';
import { useToastStore } from '../../store/toastStore';
import { btn, card, errorText, Heading, inputCls, LoadState, primaryBtn, Switch, useLoad, useT } from './ui';

const ModulesPage: React.FC = () => {
  const { t, ar, name } = useT();
  const addToast = useToastStore(s => s.addToast);
  const { refresh } = useFeatures();
  const { data, setData, error, reload } = useLoad(platformApi.overview);
  const [draft, setDraft] = useState<Record<string, boolean | null>>({});
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const config = data?.config;
  const changes = useMemo<FeatureChange[]>(() => Object.entries(draft).map(([key, enabled]) => ({ key, enabled })), [draft]);
  const base = useMemo(() => effectiveFeatures(config), [config]);
  const analysis = useMemo(() => analyzeChanges(config, changes), [config, changes]);
  if (!data || !config) return <LoadState error={error} onRetry={reload} />;

  const { next } = analysis;
  const change = (entries: FeatureChange[], replace = false) => {
    setAccepted(false);
    setDraft(prev => {
      const result = replace ? {} : { ...prev };
      for (const { key, enabled } of entries) {
        // Back to what is already saved: not a change any more.
        if (!replace && key in prev && enabled === base.has(key)) delete result[key];
        else result[key] = enabled;
      }
      return result;
    });
  };

  const q = search.trim().toLowerCase();
  const matches = (x: { labelAr: string; labelEn: string }) => x.labelAr.toLowerCase().includes(q) || x.labelEn.toLowerCase().includes(q);
  const visible = MODULES.filter(m => !q || matches(m) || m.pages.some(matches) || (m.caps ?? []).some(matches));

  const save = async () => {
    setSaving(true);
    try {
      const saved = await platformApi.saveFeatures(data.version, changes, accepted);
      setData({ ...data, ...saved });
      setDraft({});
      setAccepted(false);
      await refresh();
      addToast(t('اتحفظت التغييرات وبتتطبق على الكافيه خلال 30 ثانية', 'Saved. The cafe picks it up within 30 seconds'));
    } catch (e) {
      addToast(errorText(e), 'error');
      if (e instanceof PlatformError && e.code === 'CONFLICT') { setDraft({}); void reload(); }
    } finally { setSaving(false); }
  };

  return (
    <>
      <Heading title={t('الأقسام والموديولز', 'Modules')} hint={t('اقفل أو افتح أي قسم أو صفحة أو خاصية. مفيش حاجة بتتحفظ قبل ما تراجعها.', 'Switch any module, page or option. Nothing is saved until you review it.')} />

      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-black text-secondary">{t('باقات جاهزة:', 'Presets:')}</span>
          {PRESETS.map(p => {
            const preset = presetChanges(config, p.id);
            return (
              <button key={p.id} className={btn} onClick={() => {
                change(preset, true);
                if (!preset.length) addToast(t('الباقة دي مطبقة بالفعل', 'This preset is already applied'), 'info');
              }}>{name(p)}</button>
            );
          })}
        </div>
        <div className="relative">
          <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-secondary" />
          <input aria-label={t('بحث', 'Search')} className={`${inputCls} ps-9`} placeholder={t('ابحث عن قسم أو صفحة أو خاصية', 'Search modules, pages or options')} value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </section>

      <div className={changes.length ? 'flex flex-col-reverse xl:grid xl:grid-cols-[minmax(0,1fr)_340px] gap-5 xl:items-start' : ''}>
        <div className="space-y-3">
          {visible.map(m => (
            <ModuleCard key={m.id} module={m} next={next} base={base} live={data.live}
              open={q ? true : open[m.id] ?? false}
              onToggleOpen={() => setOpen(prev => ({ ...prev, [m.id]: !prev[m.id] }))}
              onChange={(key, enabled) => change([{ key, enabled }])} />
          ))}
          {!visible.length && <p className="text-center text-secondary font-bold py-10">{t('مفيش نتائج', 'No results')}</p>}
        </div>

        {changes.length > 0 && (
          <aside className={`${card} space-y-4 sticky top-0 z-10 max-h-[45vh] xl:max-h-[calc(100vh-3rem)] overflow-y-auto`} aria-label={t('مراجعة التغييرات', 'Review changes')}>
            <h2 className="font-black">{t('مراجعة التغييرات', 'Review changes')}</h2>
            <ul className="space-y-1.5 text-sm font-bold">
              {changes.map(c => (
                <li key={c.key} className="flex justify-between gap-2">
                  <span>{labelOf(c.key, ar ? 'ar' : 'en')}</span>
                  <span className={next.has(c.key) ? 'text-accentGreen' : 'text-red-400'}>{next.has(c.key) ? t('مفتوح', 'On') : t('مقفول', 'Off')}</span>
                </li>
              ))}
            </ul>
            <Impacts icon={<Ban size={15} />} cls="text-red-400" title={t('مينفعش يتحفظ', 'Cannot be saved')} items={analysis.blocked} />
            <Impacts icon={<Link2 size={15} />} cls="text-orange-400" title={t('هيتأثر كمان', 'Also affected')} items={analysis.cascades} />
            <Impacts icon={<AlertTriangle size={15} />} cls="text-secondary" title={t('خد بالك', 'Keep in mind')} items={analysis.warnings} />
            {analysis.ok && analysis.cascades.length > 0 && (
              <label className="flex items-start gap-2 text-sm font-bold cursor-pointer">
                <input type="checkbox" className="mt-1 accent-primary" checked={accepted} onChange={e => setAccepted(e.target.checked)} />
                {t('موافق على التغييرات اللي هتحصل تلقائيًا', 'I accept the automatic changes')}
              </label>
            )}
            <div className="flex gap-2">
              <button className={`${primaryBtn} flex-1`} disabled={saving || !analysis.ok || (analysis.cascades.length > 0 && !accepted)} onClick={save}>
                {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ التغييرات', 'Save changes')}
              </button>
              <button className={btn} disabled={saving} onClick={() => change([], true)}>{t('تراجع', 'Discard')}</button>
            </div>
          </aside>
        )}
      </div>
    </>
  );
};

const Impacts: React.FC<{ icon: React.ReactNode; cls: string; title: string; items: ImpactItem[] }> = ({ icon, cls, title, items }) => {
  const { ar } = useT();
  if (!items.length) return null;
  return (
    <div>
      <h3 className={`flex items-center gap-1.5 text-xs font-black mb-1.5 ${cls}`}>{icon} {title}</h3>
      <ul className="space-y-1.5 text-xs">
        {items.map((x, i) => <li key={i}><b>{labelOf(x.key, ar ? 'ar' : 'en')}</b><br /><span className="text-secondary">{ar ? x.impactAr : x.impactEn}</span></li>)}
      </ul>
    </div>
  );
};

const ModuleCard: React.FC<{
  module: ModuleDef; next: Set<string>; base: Set<string>; live: Overview['live'];
  open: boolean; onToggleOpen: () => void; onChange: (key: string, enabled: boolean) => void;
}> = ({ module: m, next, base, live, open, onToggleOpen, onChange }) => {
  const { t, name, ar } = useT();
  const Icon = moduleIcon(m.icon);
  const key = `module:${m.id}`;
  const on = next.has(key);
  const pagesOn = m.pages.filter(p => next.has(`page:${p.id}`)).length;

  // Work in progress right now that closing this module would hide from staff.
  const running = m.id === 'playstation' ? live.playstation : m.id === 'billiard' ? live.billiard : m.id === 'qr' ? live.pendingQr : m.id === 'pos' ? live.openShifts : 0;
  const runningText = running > 0 && base.has(key) && !on
    ? m.id === 'pos' ? t(`فيه ${running} وردية مفتوحة دلوقتي، اقفلها الأول`, `${running} open shift(s) right now; close them first`)
      : m.id === 'qr' ? t(`فيه ${running} طلب QR لسه متقفلش`, `${running} QR order(s) still unfinished`)
        : t(`فيه ${running} جلسة شغالة دلوقتي، حاسب العملاء الأول`, `${running} session(s) running right now; settle them first`)
    : '';

  return (
    <section className={`${card} !p-0 overflow-hidden`}>
      <div className="flex items-center gap-3 p-4">
        <button type="button" onClick={onToggleOpen} aria-expanded={open} className="flex items-center gap-3 flex-1 min-w-0 text-start">
          <span className={`p-2.5 rounded-xl shrink-0 ${on ? 'bg-primary/10 text-primary' : 'bg-background text-secondary'}`}><Icon size={19} /></span>
          <span className="min-w-0 flex-1">
            <span className={`block font-black ${on ? '' : 'text-secondary'}`}>{name(m)}</span>
            <span className="block text-xs text-secondary font-bold truncate">{ar ? m.descAr : m.descEn}</span>
          </span>
          {m.pages.length > 1 && <span className="text-xs text-secondary font-bold shrink-0">{pagesOn}/{m.pages.length} {t('صفحات', 'pages')}</span>}
          <ChevronDown size={17} className={`text-secondary shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {m.core
          ? <span title={t('أساسي ولا يمكن قفله', 'Essential, cannot be disabled')} className="text-secondary w-11 flex justify-center"><Lock size={16} /></span>
          : <Switch checked={on} label={name(m)} onChange={v => onChange(key, v)} />}
      </div>
      {runningText && <p role="alert" className="px-4 pb-3 text-xs font-bold text-orange-400 flex items-center gap-1.5"><AlertTriangle size={14} /> {runningText}</p>}
      {open && (
        <ul className="border-t border-cardAccent divide-y divide-cardAccent bg-background">
          {m.pages.map(p => {
            const caps = (m.caps ?? []).filter(c => c.pageId === p.id);
            const needs = (PAGES.find(x => x.id === p.id)?.dependsOn ?? []).filter(d => d.kind === 'hard').map(d => labelOf(d.target, ar ? 'ar' : 'en'));
            return (
              <li key={p.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">{name(p)}</p>
                    {needs.length > 0 && <p className="text-xs text-secondary">{t('محتاج:', 'Needs:')} {needs.join('، ')}</p>}
                  </div>
                  {p.locked
                    ? <span title={t('أساسي ولا يمكن قفله', 'Essential, cannot be disabled')} className="text-secondary w-11 flex justify-center"><Lock size={15} /></span>
                    : <Switch checked={next.has(`page:${p.id}`)} disabled={!on} label={name(p)} onChange={v => onChange(`page:${p.id}`, v)} />}
                </div>
                {caps.length > 0 && (
                  <ul className="mt-3 grid sm:grid-cols-2 gap-x-8 gap-y-2.5 ps-4 border-s-2 border-cardAccent">
                    {caps.map(c => (
                      <li key={c.id} className="flex items-center justify-between gap-3 text-xs font-bold text-secondary">
                        {name(c)}
                        <Switch checked={next.has(`cap:${c.id}`)} disabled={!next.has(`page:${p.id}`)} label={name(c)} onChange={v => onChange(`cap:${c.id}`, v)} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ModulesPage;
