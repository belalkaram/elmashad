import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CheckCircle2, CircleDashed, Loader2, RefreshCw, Send, Smartphone, Trash2, Users, XCircle } from 'lucide-react';
import { Button } from '../../components/ui/Atoms';
import { InstallCard } from '../../components/InstallCard';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../security/usePermissions';
import { api, type PushTeamMember } from '../../services/api';
import { isAndroid, isIOS } from '../../services/pwa';
import { disablePush, enablePush, inspectDevice, repairWorker, type DeviceState } from '../../services/push';
import { confirmAsync } from '../../store/confirmStore';
import { notify } from '../../store/toastStore';
import { NotificationPreferences } from './NotificationPreferences';

const RECEIPT_TIMEOUT_MS = 30000;

type TestState =
  | { step: 'idle' }
  | { step: 'sending' }
  | { step: 'waiting' | 'received'; id: string }
  | { step: 'failed'; reason: string };

type CheckStatus = 'ok' | 'fail' | 'wait';
interface Check { title: string; status: CheckStatus; detail: string; action?: React.ReactNode }

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '';

/** Where the phone itself can silence the app, which no website is able to read or change. */
const systemSettingsHint = () =>
  isIOS() ? 'افتح إعدادات الآيفون ← الإشعارات ← Terrèa، وفعّل «السماح بالإشعارات». واتأكد إن وضع التركيز مقفول.'
    : isAndroid() ? 'اضغط مطوّل على أيقونة Terrèa ← معلومات التطبيق ← الإشعارات، وفعّلها. واتأكد إن «عدم الإزعاج» مقفول.'
      : 'اضغط على علامة القفل جنب عنوان الموقع واسمح بالإشعارات، واتأكد إن إشعارات المتصفح مفعّلة في إعدادات الجهاز.';

function explainSendError(error: string | null | undefined): string {
  if (!error) return '';
  if (error === 'NOT_CONFIGURED') return 'السيرفر لسه ماتجهزش للإشعارات (مفاتيح VAPID ناقصة).';
  if (error === 'EXPIRED') return 'اشتراك الجهاز انتهى. اضغط «تفعيل» عشان يتسجل من جديد.';
  if (error === 'NOT_SHOWN') return `الإشعار وصل لكن الجهاز رفض يعرضه. ${systemSettingsHint()}`;
  if (error === 'NOT_SEEN') return systemSettingsHint();
  if (error === 'TIMEOUT') return 'خدمة الإشعارات اتأخرت في الرد. جرّب تاني.';
  return `خدمة الإشعارات رفضت الإرسال (${error.split(':')[0]}).`;
}

const ICONS: Record<CheckStatus, React.ReactNode> = {
  ok: <CheckCircle2 size={22} className="text-accentGreen" aria-label="سليم" />,
  fail: <XCircle size={22} className="text-red-500" aria-label="فيه مشكلة" />,
  wait: <CircleDashed size={22} className="text-secondary" aria-label="في الانتظار" />,
};

const NotificationSettings: React.FC = () => {
  const { userId } = useAuth();
  const { can, isSuperuser } = usePermissions();
  const canSeeTeam = isSuperuser || can('users', 'view');
  const [device, setDevice] = useState<DeviceState | null>(null);
  const [team, setTeam] = useState<PushTeamMember[]>([]);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestState>({ step: 'idle' });
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const [state, members] = await Promise.all([
        inspectDevice(userId),
        canSeeTeam ? api.push.team() : Promise.resolve([]),
      ]);
      if (!mounted.current) return;
      setDevice(state);
      setTeam(members);
      setLoadError('');
    } catch (err: any) {
      if (mounted.current) setLoadError(err?.message || 'تعذر فحص الإشعارات');
    }
  }, [userId, canSeeTeam]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    // Coming back from the phone's settings: check again.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { mounted.current = false; document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  // Follow the test until the device's receipt arrives, then until the user answers (or taps the notification).
  const testId = test.step === 'waiting' || test.step === 'received' ? test.id : null;
  const waiting = test.step === 'waiting';
  useEffect(() => {
    if (!testId) return;
    const deadline = Date.now() + RECEIPT_TIMEOUT_MS;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const delivery = await api.push.delivery(testId);
        if (stopped) return;
        if (delivery.seenAt) { setTest({ step: 'idle' }); void refresh(); return; }
        if (delivery.error) { setTest({ step: 'failed', reason: explainSendError(delivery.error) }); void refresh(); return; }
        if (delivery.receivedAt) { if (waiting) setTest({ step: 'received', id: testId }); return; }
      } catch { /* a dropped connection is covered by the deadline */ }
      if (!stopped && waiting && Date.now() > deadline) {
        setTest({ step: 'failed', reason: 'الجهاز ما أكدش الاستلام خلال 30 ثانية. اتأكد من الإنترنت، واقفل توفير الطاقة، وجرّب تاني.' });
      }
    }, 1500);
    return () => { stopped = true; clearInterval(timer); };
  }, [testId, waiting, refresh]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); } catch (err: any) { notify.error(err?.message || 'حصلت مشكلة، جرّب تاني'); }
    await refresh();
    setBusy(false);
  };

  const startTest = async (deviceId: string) => {
    setTest({ step: 'sending' });
    try {
      const sent = await api.push.test(deviceId);
      setTest(sent.ok ? { step: 'waiting', id: sent.id } : { step: 'failed', reason: explainSendError(sent.error) });
    } catch (err: any) {
      setTest({ step: 'failed', reason: err?.message || 'تعذر إرسال الاختبار' });
    }
    await refresh();
  };

  const enable = () => run(async () => {
    const permission = await enablePush(userId!, device!.server.publicKey!);
    if (permission !== 'granted') return;
    const state = await inspectDevice(userId);
    if (state.server.device) await startTest(state.server.device.id);
  });

  const answer = (seen: boolean) => run(async () => {
    if (test.step !== 'received') return;
    await api.push.confirm(test.id, seen);
    setTest(seen ? { step: 'idle' } : { step: 'failed', reason: explainSendError('NOT_SEEN') });
  });

  const removeDevice = async (id: string, isThis: boolean) => {
    if (!(await confirmAsync('الجهاز ده مش هيوصله إشعارات لحد ما تفعّله تاني.', { title: 'إيقاف الإشعارات' }))) return;
    await run(() => (isThis ? disablePush(id) : api.push.removeDevice(id)));
    if (isThis) setTest({ step: 'idle' });
  };

  if (loadError && !device) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-cardAccent bg-surface p-8 text-center">
        <p className="mb-4 font-bold text-textPrimary">{loadError}</p>
        <Button onClick={() => void refresh()}>إعادة المحاولة</Button>
      </div>
    );
  }
  if (!device) {
    return <div className="flex justify-center p-16"><Loader2 className="animate-spin text-primary" aria-label="جاري الفحص" /></div>;
  }

  const { server } = device;
  const mine = server.device;
  const usable = device.supported && !device.needsInstall;
  const granted = usable && device.permission === 'granted';
  const registered = granted && device.worker && device.subscribed && server.configured;
  const confirmed = registered && Boolean(mine?.lastConfirmedAt) && test.step === 'idle';
  const testing = test.step === 'sending' || test.step === 'waiting' || test.step === 'received';
  const enableButton = <Button size="sm" className="!text-xs" disabled={busy || !server.configured} onClick={enable}>تفعيل</Button>;

  const checks: Check[] = [
    {
      title: 'الجهاز بيدعم الإشعارات',
      status: device.supported ? 'ok' : device.needsInstall ? 'wait' : 'fail',
      detail: device.supported ? '' : device.needsInstall ? 'هيتفحص بعد إضافة التطبيق للشاشة.'
        : isIOS() ? 'محتاج iOS 16.4 أو أحدث. حدّث الجهاز من الإعدادات ← عام.' : 'استخدم نسخة حديثة من Chrome.',
    },
    {
      title: 'التطبيق على الشاشة الرئيسية',
      status: device.needsInstall ? 'fail' : 'ok',
      detail: device.needsInstall ? 'الآيفون مابيسمحش بالإشعارات غير للتطبيق المفتوح من الشاشة الرئيسية. الخطوات فوق.'
        : device.installed ? '' : 'مش شرط على الجهاز ده، لكن التثبيت أفضل.',
    },
    {
      title: 'الإذن بالإشعارات',
      status: granted ? 'ok' : usable && device.permission === 'denied' ? 'fail' : 'wait',
      detail: granted ? '' : !usable ? '' : device.permission === 'denied' ? `الإشعارات مرفوضة على الجهاز. ${systemSettingsHint()}` : 'اضغط «تفعيل» ووافق على الرسالة اللي هتظهر.',
      action: usable && device.permission === 'default' ? enableButton : undefined,
    },
    {
      title: 'خدمة التطبيق في الخلفية',
      status: device.worker ? 'ok' : usable ? 'fail' : 'wait',
      detail: device.worker || !usable ? '' : 'الخدمة اللي بتستقبل الإشعارات مش شغالة.',
      action: !device.worker && usable ? <Button size="sm" className="!text-xs" disabled={busy} onClick={() => run(repairWorker)}>إصلاح</Button> : undefined,
    },
    {
      title: 'الجهاز مسجّل على السيرفر',
      status: registered ? 'ok' : !server.configured || granted ? 'fail' : 'wait',
      detail: registered ? '' : !server.configured ? explainSendError('NOT_CONFIGURED') : granted ? 'الاشتراك مش محفوظ لحسابك على الجهاز ده.' : '',
      action: !registered && granted && device.worker ? enableButton : undefined,
    },
    {
      title: 'إشعار تجريبي وصل وظهر فعلاً',
      status: confirmed ? 'ok' : test.step === 'failed' ? 'fail' : 'wait',
      detail: confirmed ? `آخر تأكيد: ${formatDate(mine!.lastConfirmedAt)}`
        : test.step === 'failed' ? test.reason
          : test.step === 'waiting' || test.step === 'sending' ? 'اتبعت، ومستنيين رد الجهاز…'
            : test.step === 'received' ? 'الجهاز استلم الإشعار. ظهرلك على الشاشة؟'
              : registered ? (mine?.lastError ? explainSendError(mine.lastError) : 'ابعت إشعار تجريبي عشان نتأكد.') : '',
      action: test.step === 'received' ? (
        <div className="flex gap-2">
          <Button size="sm" className="!text-xs" disabled={busy} onClick={() => answer(true)}>أيوه، ظهر</Button>
          <Button size="sm" variant="outline" className="!text-xs" disabled={busy} onClick={() => answer(false)}>لأ</Button>
        </div>
      ) : testing ? <Loader2 size={20} className="animate-spin text-primary" /> : registered ? (
        <Button size="sm" variant={confirmed ? 'outline' : 'primary'} className="gap-1.5 !text-xs" disabled={busy} onClick={() => startTest(mine!.id)}>
          <Send size={14} /> {confirmed ? 'اختبار جديد' : 'ابعت إشعار'}
        </Button>
      ) : undefined,
    },
  ];

  const summary = confirmed
    ? { tone: 'border-accentGreen/50 bg-accentGreen/10', dot: 'bg-accentGreen', title: 'مفعّل ومؤكد', text: 'الإشعارات بتوصل للجهاز ده وبتظهر عليه.' }
    : registered
      ? { tone: 'border-amber-500/50 bg-amber-500/10', dot: 'bg-amber-500', title: 'محتاج تأكيد', text: 'الجهاز مسجّل، وفاضل اختبار ناجح.' }
      : { tone: 'border-red-500/40 bg-red-500/10', dot: 'bg-red-500', title: 'غير مفعّل', text: 'كمّل الخطوات اللي عليها علامة حمرا أو رمادي بالترتيب.' };

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-12">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-2xl font-black text-textPrimary"><BellRing size={24} className="text-primary" /> الإشعارات</h2>
        <button onClick={() => void run(async () => {})} disabled={busy} aria-label="إعادة الفحص" className="flex h-10 w-10 items-center justify-center rounded-xl border border-cardAccent bg-surface text-secondary">
          <RefreshCw size={18} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>

      <InstallCard />

      <div role="status" className={`flex items-center gap-3 rounded-3xl border p-5 ${summary.tone}`}>
        <span className={`h-4 w-4 shrink-0 rounded-full ${summary.dot}`} />
        <div>
          <p className="text-lg font-black text-textPrimary">{summary.title}</p>
          <p className="text-sm font-bold text-secondary">{summary.text}</p>
        </div>
      </div>

      <ol className="divide-y divide-cardAccent rounded-3xl border border-cardAccent bg-surface px-5">
        {checks.map(check => (
          <li key={check.title} className="flex flex-wrap items-center gap-3 py-4">
            <span className="shrink-0">{ICONS[check.status]}</span>
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-black text-textPrimary">{check.title}</p>
              {check.detail && <p className="mt-0.5 text-xs font-bold leading-relaxed text-secondary">{check.detail}</p>}
            </div>
            {check.action}
          </li>
        ))}
      </ol>

      {server.devices.length > 0 && (
        <section className="rounded-3xl border border-cardAccent bg-surface p-5">
          <h3 className="mb-3 flex items-center gap-2 font-black text-textPrimary"><Smartphone size={18} className="text-primary" /> أجهزتي</h3>
          <ul className="space-y-2">
            {server.devices.map(d => (
              <li key={d.id} className="flex items-center gap-3 rounded-2xl border border-cardAccent bg-background p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black text-textPrimary">{d.deviceName}{d.id === mine?.id ? ' · الجهاز ده' : ''}</p>
                  <p className="text-xs font-bold text-secondary">{d.lastConfirmedAt ? `مؤكد: ${formatDate(d.lastConfirmedAt)}` : 'لسه ماتأكدش'}</p>
                </div>
                <button onClick={() => void removeDevice(d.id, d.id === mine?.id)} disabled={busy} aria-label={`إيقاف ${d.deviceName}`} className="flex h-10 w-10 items-center justify-center rounded-xl text-red-500">
                  <Trash2 size={18} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NotificationPreferences />

      {canSeeTeam && team.length > 0 && (
        <section className="rounded-3xl border border-cardAccent bg-surface p-5">
          <h3 className="mb-3 flex items-center gap-2 font-black text-textPrimary"><Users size={18} className="text-primary" /> حالة الفريق</h3>
          <ul className="divide-y divide-cardAccent">
            {team.map(member => (
              <li key={member.id} className="flex items-center justify-between gap-3 py-2.5 text-sm font-bold">
                <span className="text-textPrimary">{member.name}</span>
                <span className={member.confirmed ? 'text-accentGreen' : 'text-secondary'}>
                  {member.confirmed ? 'مؤكد' : member.devices ? 'محتاج تأكيد' : 'غير مفعّل'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default NotificationSettings;
