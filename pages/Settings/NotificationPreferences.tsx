import React, { useEffect, useState } from 'react';
import { Moon, SlidersHorizontal, Smartphone } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFeatures } from '../../context/FeaturesContext';
import { api } from '../../services/api';
import { notify } from '../../store/toastStore';
import { useNotificationStore } from '../../store/notificationStore';
import {
  NOTIFICATION_GROUPS, modeOf, featureOf, typesForPermissions, type NotificationMode, type NotificationPrefs,
} from '../../core/notifications.mjs';

const MODES: { id: NotificationMode; label: string }[] = [
  { id: 'off', label: 'إيقاف' },
  { id: 'list', label: 'جرس بس' },
  { id: 'push', label: 'جرس + موبايل' },
];

/** What this user wants to be told about, and when their phone must stay silent. */
export const NotificationPreferences: React.FC = () => {
  const { permissions } = useAuth();
  const { isOn } = useFeatures();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.notifications.prefs().then(p => { if (active) setPrefs(p); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  if (failed) return <p role="alert" className="text-sm font-bold text-red-500">تعذر تحميل اختيارات الإشعارات. افتح الصفحة تاني.</p>;
  const types = typesForPermissions(permissions).filter(t => isOn(featureOf(t)));
  if (!prefs || types.length === 0) return null;

  const save = async (next: NotificationPrefs) => {
    const before = prefs;
    setPrefs(next);
    setSaving(true);
    try {
      setPrefs(await api.notifications.savePrefs(next));
      void useNotificationStore.getState().refresh('ar');
    } catch (err: any) {
      setPrefs(before);
      notify.error(err?.message || 'الاختيار ماتحفظش، جرّب تاني');
    }
    setSaving(false);
  };

  const quiet = prefs.quiet;
  const setQuiet = (change: Partial<{ from: string; to: string }>) => {
    const next = { from: '23:00', to: '08:00', ...quiet, ...change };
    if (!next.from || !next.to) return;
    if (next.from === next.to) { notify.error('وقت البداية والنهاية لازم يكونوا مختلفين'); return; }
    void save({ ...prefs, quiet: next });
  };

  return (
    <>
      <section className="rounded-3xl border border-cardAccent bg-surface p-5">
        <h3 className="flex items-center gap-2 font-black text-textPrimary"><SlidersHorizontal size={18} className="text-primary" /> عايز إشعارات بإيه؟</h3>
        <p className="mt-1 text-xs font-bold text-secondary">الاختيارات دي ليك إنت بس، وبتظهرلك الأنواع اللي عندك صلاحية عليها.</p>
        {NOTIFICATION_GROUPS.map(group => {
          const inGroup = types.filter(t => t.group === group.id);
          if (inGroup.length === 0) return null;
          return (
            <div key={group.id} className="mt-5">
              <h4 className="mb-1 text-xs font-black text-secondary">{group.ar}</h4>
              <ul className="divide-y divide-cardAccent">
                {inGroup.map(t => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                    <label htmlFor={`ntf-${t.id}`} className="min-w-0 flex-1 text-sm font-bold text-textPrimary">{t.ar}</label>
                    <select id={`ntf-${t.id}`} value={modeOf(prefs, t)} disabled={saving}
                      onChange={e => void save({ ...prefs, modes: { ...prefs.modes, [t.id]: e.target.value as NotificationMode } })}
                      className="h-11 w-40 shrink-0 rounded-xl border border-cardAccent bg-background px-3 text-sm font-black text-textPrimary">
                      {MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="rounded-3xl border border-cardAccent bg-surface p-5">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span>
            <span className="flex items-center gap-2 font-black text-textPrimary"><Smartphone size={18} className="text-primary" /> إشعار على نفس الجهاز</span>
            <span className="mt-1 block text-xs font-bold text-secondary">يوصلك إشعار حتى لو إنت اللي عملت العملية من الجهاز ده. لو قفلته، باقي أجهزتك بس اللي هتستلم.</span>
          </span>
          <input type="checkbox" className="h-6 w-6 shrink-0 accent-[var(--color-primary)]" checked={prefs.ownDevice} disabled={saving}
            onChange={e => void save({ ...prefs, ownDevice: e.target.checked })} />
        </label>
      </section>

      <section className="rounded-3xl border border-cardAccent bg-surface p-5">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span>
            <span className="flex items-center gap-2 font-black text-textPrimary"><Moon size={18} className="text-primary" /> ساعات الهدوء</span>
            <span className="mt-1 block text-xs font-bold text-secondary">الموبايل مايرنش في الوقت ده (بتوقيت القاهرة)، والإشعارات بتستناك في الجرس.</span>
          </span>
          <input type="checkbox" className="h-6 w-6 shrink-0 accent-[var(--color-primary)]" checked={Boolean(quiet)} disabled={saving}
            onChange={e => (e.target.checked ? setQuiet({}) : void save({ ...prefs, quiet: null }))} />
        </label>
        {quiet && (
          <div className="mt-4 flex flex-wrap gap-4">
            {([['from', 'من'], ['to', 'إلى']] as const).map(([key, text]) => (
              <label key={key} className="flex items-center gap-2 text-sm font-bold text-secondary">
                {text}
                <input type="time" value={quiet[key]} disabled={saving} onChange={e => setQuiet({ [key]: e.target.value })}
                  className="h-11 rounded-xl border border-cardAccent bg-background px-3 font-black text-textPrimary" />
              </label>
            ))}
          </div>
        )}
      </section>
    </>
  );
};
