import { SelectField } from '../../components/ui/filters/SelectField';
// Rename, re-icon, regroup and reorder the cafe's sections, and choose which of them cashiers can open.
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { moduleIcon } from '../../components/moduleIcons';
import { Modal } from '../../components/ui/Modal';
import { effectiveFeatures, ICON_NAMES, PAGES, resolveGroups, resolvePage, type GroupCustom, type PageCustom, type ResolvedPage } from '../../core/modules.mjs';
import { useFeatures } from '../../context/FeaturesContext';
import { platformApi, PlatformError } from '../../services/platformApi';
import { useToastStore } from '../../store/toastStore';
import { btn, card, errorText, Field, Heading, inputCls, LoadState, primaryBtn, Switch, useLoad, useT } from './ui';

interface Layout { groups: Record<string, GroupCustom>; pages: Record<string, PageCustom> }

const SidebarPage: React.FC = () => {
  const { t, name } = useT();
  const addToast = useToastStore(s => s.addToast);
  const { refresh } = useFeatures();
  const { data, setData, error, reload } = useLoad(platformApi.overview);
  const [layout, setLayout] = useState<Layout>({ groups: {}, pages: {} });
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const saved = data?.config;
  useEffect(() => { if (saved) setLayout({ groups: saved.groups, pages: saved.pages }); }, [saved]);
  const features = useMemo(() => effectiveFeatures(saved), [saved]);
  if (!data || !saved) return <LoadState error={error} onRetry={reload} />;

  const dirty = JSON.stringify(layout) !== JSON.stringify({ groups: saved.groups, pages: saved.pages });
  const groups = resolveGroups(layout);
  const pages = PAGES.filter(p => !p.hidden).map(p => resolvePage(layout, p.id)!).sort((a, b) => a.order - b.order);

  const patchPage = (id: string, patch: PageCustom) => setLayout(l => ({ ...l, pages: { ...l.pages, [id]: { ...l.pages[id], ...patch } } }));
  const patchGroup = (id: string, patch: GroupCustom) => setLayout(l => ({ ...l, groups: { ...l.groups, [id]: { ...l.groups[id], ...patch } } }));

  // Reordering writes the whole sequence, so positions stay unambiguous.
  const move = <T extends { id: string }>(list: T[], index: number, step: -1 | 1, kind: 'groups' | 'pages', all: T[]) => {
    const other = list[index + step];
    if (!other) return;
    const order = all.map(x => x.id);
    const a = order.indexOf(list[index].id);
    const b = order.indexOf(other.id);
    [order[a], order[b]] = [order[b], order[a]];
    setLayout(l => ({ ...l, [kind]: order.reduce((acc, id, i) => ({ ...acc, [id]: { ...l[kind][id], order: i } }), { ...l[kind] }) }));
  };

  const addGroup = () => {
    const id = `custom-${Date.now().toString(36)}`;
    setLayout(l => ({ ...l, groups: { ...l.groups, [id]: { labelAr: 'مجموعة جديدة', labelEn: 'New group', order: groups.length } } }));
  };
  const removeGroup = (id: string) => setLayout(l => {
    const { [id]: _removed, ...rest } = l.groups;
    const nextPages = Object.fromEntries(Object.entries(l.pages).map(([pid, p]) => [pid, p.group === id ? { ...p, group: undefined } : p]));
    return { groups: rest, pages: nextPages };
  });

  const save = async () => {
    setSaving(true);
    try {
      const result = await platformApi.saveLayout(data.version, layout);
      setData({ ...data, ...result });
      await refresh();
      addToast(t('اتحفظت القائمة وبتظهر في الكافيه خلال 30 ثانية', 'Saved. The cafe picks it up within 30 seconds'));
    } catch (e) {
      addToast(errorText(e), 'error');
      if (e instanceof PlatformError && e.code === 'CONFLICT') void reload();
    } finally { setSaving(false); }
  };

  const arrows = (onMove: (step: -1 | 1) => void, first: boolean, last: boolean, label: string) => (
    <span className="flex gap-1">
      <button className={`${btn} !p-1.5`} disabled={first} aria-label={`${t('لفوق', 'Move up')}: ${label}`} onClick={() => onMove(-1)}><ArrowUp size={14} /></button>
      <button className={`${btn} !p-1.5`} disabled={last} aria-label={`${t('لتحت', 'Move down')}: ${label}`} onClick={() => onMove(1)}><ArrowDown size={14} /></button>
    </span>
  );

  return (
    <>
      <Heading title={t('القائمة والأسماء', 'Menu & names')} hint={t('غيّر اسم وأيقونة وترتيب ومجموعة أي قسم، وحدد الكاشير يشوف إيه.', 'Change any section’s name, icon, order and group, and choose what cashiers see.')}>
        <button className={btn} onClick={addGroup}><Plus size={14} /> {t('مجموعة جديدة', 'New group')}</button>
        <button className={btn} onClick={() => setLayout({ groups: {}, pages: {} })}><RotateCcw size={14} /> {t('رجوع للافتراضي', 'Reset to default')}</button>
        {dirty && <button className={btn} onClick={() => setLayout({ groups: saved.groups, pages: saved.pages })}>{t('تراجع', 'Discard')}</button>}
        <button className={primaryBtn} disabled={!dirty || saving} onClick={save}>{saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ القائمة', 'Save menu')}</button>
      </Heading>

      {groups.map((g, gi) => {
        const items = pages.filter(p => p.group === g.id);
        return (
          <section key={g.id} className={`${card} !p-0 overflow-hidden`}>
            <div className="flex flex-wrap items-center gap-2 p-3 bg-background border-b border-cardAccent">
              <input aria-label={t('اسم المجموعة بالعربي', 'Group name (Arabic)')} className={`${inputCls} !w-44`} value={layout.groups[g.id]?.labelAr ?? g.labelAr} onChange={e => patchGroup(g.id, { labelAr: e.target.value })} />
              <input aria-label={t('اسم المجموعة بالإنجليزي', 'Group name (English)')} dir="ltr" className={`${inputCls} !w-44`} value={layout.groups[g.id]?.labelEn ?? g.labelEn} onChange={e => patchGroup(g.id, { labelEn: e.target.value })} />
              <span className="ms-auto flex items-center gap-1">
                {!g.builtIn && <button className={`${btn} !p-1.5 text-red-400`} aria-label={`${t('حذف المجموعة', 'Delete group')}: ${name(g)}`} onClick={() => removeGroup(g.id)}><Trash2 size={14} /></button>}
                {arrows(step => move(groups, gi, step, 'groups', groups), gi === 0, gi === groups.length - 1, name(g))}
              </span>
            </div>
            <ul className="divide-y divide-cardAccent">
              {items.map((p, pi) => {
                const Icon = moduleIcon(p.icon);
                const off = !features.has(`page:${p.id}`);
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                    <Icon size={18} className={off ? 'text-secondary' : 'text-primary'} />
                    <span className={`font-bold text-sm flex-1 min-w-[130px] ${off ? 'text-secondary' : ''}`}>{name(p)} {off && <span className="text-xs">({t('مقفول', 'off')})</span>}</span>
                    {!p.adminOnly && (
                      <span className="flex items-center gap-2 text-xs font-bold text-secondary">
                        {t('الكاشير', 'Cashier')}
                        <Switch checked={p.cashier} label={`${t('الكاشير يشوف', 'Cashier can open')}: ${name(p)}`} onChange={v => patchPage(p.id, { cashier: v })} />
                      </span>
                    )}
                    <button className={`${btn} !p-1.5`} aria-label={`${t('تعديل', 'Edit')}: ${name(p)}`} onClick={() => setEditing(p.id)}><Pencil size={14} /></button>
                    {arrows(step => move(items, pi, step, 'pages', pages), pi === 0, pi === items.length - 1, name(p))}
                  </li>
                );
              })}
              {!items.length && <li className="px-4 py-3 text-xs text-secondary font-bold">{t('فاضية، ومش هتظهر في القائمة', 'Empty, so it is not shown in the menu')}</li>}
            </ul>
          </section>
        );
      })}

      {editing && (
        <PageDialog page={resolvePage(layout, editing)!} groups={groups} onClose={() => setEditing(null)}
          onSave={patch => { patchPage(editing, patch); setEditing(null); }} />
      )}
    </>
  );
};

const PageDialog: React.FC<{ page: ResolvedPage; groups: ReturnType<typeof resolveGroups>; onClose: () => void; onSave: (p: PageCustom) => void }> = ({ page, groups, onClose, onSave }) => {
  const { t, name } = useT();
  const [f, setF] = useState({ labelAr: page.labelAr, labelEn: page.labelEn, icon: page.icon, group: page.group });
  return (
    <Modal isOpen onClose={onClose}>
      <Modal.Header title={t('تعديل القسم', 'Edit section')} subtitle={t('سيب الاسم فاضي عشان يرجع للأصلي', 'Leave a name empty to restore the original')} />
      <Modal.Body>
        <form id="page-edit" className="space-y-4" onSubmit={e => { e.preventDefault(); onSave(f); }}>
          <Field id="pg-ar" label={t('الاسم بالعربي', 'Arabic name')}><input id="pg-ar" maxLength={40} className={inputCls} value={f.labelAr} onChange={e => setF({ ...f, labelAr: e.target.value })} /></Field>
          <Field id="pg-en" label={t('الاسم بالإنجليزي', 'English name')}><input id="pg-en" dir="ltr" maxLength={40} className={inputCls} value={f.labelEn} onChange={e => setF({ ...f, labelEn: e.target.value })} /></Field>
          <Field id="pg-group" label={t('المجموعة', 'Group')}>
            <SelectField value={f.group} onChange={(v: string) => setF({ ...f, group: v })}>
              {groups.map(g => <option key={g.id} value={g.id}>{name(g)}</option>)}
            </SelectField>
          </Field>
          <fieldset>
            <legend className="text-xs font-black text-secondary mb-1.5">{t('الأيقونة', 'Icon')}</legend>
            <div className="grid grid-cols-8 gap-1.5">
              {ICON_NAMES.map(n => {
                const Icon = moduleIcon(n);
                return (
                  <button key={n} type="button" aria-label={n} aria-pressed={f.icon === n} onClick={() => setF({ ...f, icon: n })}
                    className={`p-2 rounded-xl border flex justify-center ${f.icon === n ? 'border-primary text-primary bg-primary/10' : 'border-cardAccent text-secondary'}`}><Icon size={17} /></button>
                );
              })}
            </div>
          </fieldset>
        </form>
      </Modal.Body>
      <Modal.Footer><button form="page-edit" className={`${primaryBtn} w-full`}>{t('تطبيق', 'Apply')}</button></Modal.Footer>
    </Modal>
  );
};

export default SidebarPage;
