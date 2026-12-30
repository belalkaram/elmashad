// الإعدادات - الطباعة: مقاس الورق وعدد النسخ وشكل إيصال العميل وورقة المطبخ، بمعاينة من نفس محرك الطباعة
import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Printer, Save } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useLanguage } from '../../context/LanguageContext';
import { notify } from '../../store/toastStore';
import { openDocument, type DocumentSource } from '../../store/documentStore';
import { MAX_COPIES, normalizePrinting, ROLL_WIDTHS, type PrintSettings as Printing } from '../../core/printing.mjs';
import { buildKitchenTicket, buildReceipt, orderSlip } from '../../utils/printService';
import type { Order } from '../../types';

type Kind = 'receipt' | 'kitchen';

/** An order with a bit of everything, so each switch has something to show or hide. */
const SAMPLE = {
  id: 'sample', orderNumber: '1024', type: 'dine-in', tableName: '5', customerName: 'أحمد علي',
  status: 'completed', paymentMethod: 'cash', subtotal: 185, discount: 0, serviceCharge: 0, tax: 0, total: 185, amountReceived: 200,
  createdAt: new Date().toISOString(), performedBy: { name: 'الكاشير', role: 'cashier' },
  items: [
    { id: 'a', nameAr: 'كابتشينو', nameEn: 'Cappuccino', quantity: 2, totalItemPrice: 55, selectedVariant: { id: 'l', nameAr: 'كبير', nameEn: 'Large' }, selectedAddons: [{ id: 's', nameAr: 'شوت إضافي', nameEn: 'Extra shot' }], notes: 'بدون سكر' },
    { id: 'b', nameAr: 'تشيز كيك', nameEn: 'Cheesecake', quantity: 1, totalItemPrice: 75, selectedAddons: [] },
  ],
} as unknown as Order;

const SWITCHES: Record<Kind, [string, string, string][]> = {
  receipt: [
    ['logo', 'الشعار', 'Logo'], ['shopName', 'اسم المكان', 'Shop name'], ['branch', 'الفرع', 'Branch'], ['address', 'العنوان', 'Address'],
    ['phone', 'التليفون', 'Phone'], ['taxId', 'الرقم الضريبي', 'Tax number'], ['dateTime', 'التاريخ والوقت', 'Date and time'], ['orderType', 'نوع الطلب', 'Order type'],
    ['cashier', 'اسم الكاشير', 'Cashier'], ['customer', 'اسم العميل', 'Customer'], ['unitPrice', 'سعر القطعة', 'Unit price'], ['addons', 'الإضافات', 'Extras'],
    ['payment', 'تفاصيل الدفع', 'Payment details'],
  ],
  kitchen: [
    ['table', 'رقم الطاولة', 'Table'], ['orderType', 'نوع الطلب', 'Order type'], ['dateTime', 'الوقت', 'Time'], ['cashier', 'اسم الكاشير', 'Cashier'],
    ['customer', 'اسم العميل', 'Customer'], ['addons', 'الإضافات', 'Extras'], ['notes', 'الملاحظات', 'Notes'], ['prices', 'الأسعار', 'Prices'],
  ],
};

const card = 'bg-surface p-5 rounded-3xl border border-cardAccent space-y-4';
const field = 'w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold text-sm';
const label = 'text-secondary text-xs font-bold block mb-2';

const Choice = <T extends string | number>({ title, value, options, onChange }: { title: string; value: T; options: [T, string][]; onChange: (v: T) => void }) => (
  <div>
    <span className={label}>{title}</span>
    <div className="flex gap-2 flex-wrap" role="group" aria-label={title}>
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}
          className={`min-h-[44px] flex-1 px-3 rounded-2xl text-sm font-black border ${option === value ? 'bg-primary text-background border-primary' : 'bg-background text-textPrimary border-cardAccent'}`}>
          {text}
        </button>
      ))}
    </div>
  </div>
);

/** Drawn by the engine that makes the printed page, so what shows here is what comes out. */
const Preview: React.FC<{ source: DocumentSource; ar: boolean }> = ({ source, ar }) => {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify([source.html, source.roll]);
  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { renderDocument } = await import('../../utils/documentRender');
        const result = await renderDocument(source, () => {}, abort.signal);
        const [first, ...rest] = result.pages;
        rest.forEach(p => URL.revokeObjectURL(p.url));
        if (abort.signal.aborted) { URL.revokeObjectURL(first.url); return; }
        setFailed(false);
        setUrl(first.url);
      } catch (err) {
        if (!abort.signal.aborted) { console.error('Preview failed:', err); setFailed(true); }
      }
    }, 350);
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  if (failed) return <p className="text-secondary text-sm font-bold text-center py-10">{ar ? 'تعذر تجهيز المعاينة' : 'Preview failed'}</p>;
  if (!url) return <Loader2 size={28} className="animate-spin text-primary mx-auto my-10" />;
  return <img src={url} alt={ar ? 'معاينة الورقة' : 'Page preview'} className="mx-auto bg-white shadow-lg h-auto" style={{ width: `${(source.roll?.widthMm ?? 80) * 3.78}px`, maxWidth: '100%' }} />;
};

const PrintSettings: React.FC = () => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const { settings, updateSettings } = useData();
  const [draft, setDraft] = useState<Printing>(() => normalizePrinting(settings.printing));
  const [kind, setKind] = useState<Kind>('receipt');
  const saved = JSON.stringify(settings.printing ?? null);
  useEffect(() => { setDraft(normalizePrinting(settings.printing)); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const paper = draft[kind];
  const set = (patch: object) => setDraft(d => ({ ...d, [kind]: { ...d[kind], ...patch } }));
  const currency = ar ? settings.currencyAr : settings.currencyEn;

  const source = useMemo(() => {
    const options = { settings: { ...settings, printing: draft }, currency, language };
    return kind === 'receipt' ? buildReceipt({ ...options, order: SAMPLE }) : buildKitchenTicket({ ...options, slip: orderSlip(SAMPLE) });
  }, [draft, kind, settings, currency, language]);

  const save = () => {
    updateSettings({ ...settings, printing: normalizePrinting(draft) });
    notify.success(t('تم حفظ إعدادات الطباعة', 'Print settings saved'));
  };

  const copyOptions = Array.from({ length: MAX_COPIES }, (_, i) => [i + 1, String(i + 1)] as [number, string]);
  const changed = JSON.stringify(draft) !== JSON.stringify(normalizePrinting(settings.printing));

  return (
    <div className="space-y-5 pb-12 font-cairo">
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <h2 className="text-2xl font-black text-textPrimary">{t('إعدادات الطباعة', 'Printing')}</h2>
        <button type="button" onClick={save} disabled={!changed} className="flex items-center gap-2 bg-primary text-background px-6 py-3 rounded-2xl font-black text-sm disabled:opacity-50">
          <Save size={18} />{t('حفظ', 'Save')}
        </button>
      </div>

      <Choice title={t('بتظبط أنهي ورقة؟', 'Which print?')} value={kind} onChange={(v: Kind) => setKind(v)}
        options={[['receipt', t('إيصال العميل', 'Customer receipt')], ['kitchen', t('ورقة المطبخ', 'Kitchen ticket')]]} />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <div className="space-y-5">
          <div className={card}>
            <Choice title={t('عدد النسخ', 'Copies')} value={paper.copies} options={copyOptions} onChange={copies => set({ copies })} />
            <Choice title={t('عرض رول الورق', 'Roll width')} value={paper.width} options={ROLL_WIDTHS.map(w => [w, `${w}mm`])} onChange={width => set({ width })} />
            <Choice title={t('حجم الخط', 'Text size')} value={paper.textSize} onChange={textSize => set({ textSize })}
              options={[['small', t('صغير', 'Small')], ['normal', t('عادي', 'Normal')], ['large', t('كبير', 'Large')]]} />
            <div>
              <label className={label} htmlFor="print-margin">{t(`الهامش الجانبي: ${paper.margin}mm (زوّده لو الطابعة بتقص الأطراف)`, `Side margin: ${paper.margin}mm (raise it if edges are cut off)`)}</label>
              <input id="print-margin" type="range" min={0} max={8} step={1} value={paper.margin} onChange={e => set({ margin: Number(e.target.value) })} className="w-full accent-primary" />
            </div>
            <p className="text-xs font-bold text-secondary">{t('لو الاتنين بيطبعوا تلقائي، بيطلعوا بعد البيع في أمر طباعة واحد: إيصال العميل وبعده ورقة المطبخ.', 'When both print automatically, a sale is one print job: the receipt, then the kitchen ticket.')}</p>
            <label className="flex items-center gap-3 text-sm font-black text-textPrimary min-h-[44px]">
              <input type="checkbox" className="w-5 h-5 accent-primary" checked={paper.auto} onChange={e => set({ auto: e.target.checked })} />
              {kind === 'receipt'
                ? t('افتح الطباعة تلقائياً بعد كل بيع', 'Open printing after every sale')
                : t('افتح الطباعة تلقائياً مع كل طلب يتسجل من الجهاز ده', 'Open printing for every order taken on this device')}
            </label>
          </div>

          <div className={card}>
            <h3 className="font-black text-textPrimary">{t('اللي يظهر في الورقة', 'What the page shows')}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SWITCHES[kind].map(([key, arabic, english]) => (
                <label key={key} className="flex items-center gap-2 p-3 bg-background border border-cardAccent rounded-2xl text-xs font-black text-textPrimary">
                  <input type="checkbox" className="w-5 h-5 accent-primary" checked={Boolean((paper as unknown as Record<string, boolean>)[key])} onChange={e => set({ [key]: e.target.checked })} />
                  {t(arabic, english)}
                </label>
              ))}
            </div>
            <div>
              <label className={label} htmlFor="print-header">{kind === 'kitchen' ? t('عنوان الورقة', 'Title') : t('سطر أعلى الإيصال', 'Line at the top')}</label>
              <textarea id="print-header" rows={2} maxLength={200} className={field} value={paper.header} onChange={e => set({ header: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="print-footer">{t('سطر أسفل الورقة', 'Line at the bottom')}</label>
              <textarea id="print-footer" rows={2} maxLength={200} className={field} value={paper.footer} onChange={e => set({ footer: e.target.value })} />
            </div>
          </div>

          <div className={card}>
            <h3 className="font-black text-textPrimary">{t('فاتورة A4 (طابعة عادية)', 'A4 invoice (office printer)')}</h3>
            <Choice title={t('عدد النسخ', 'Copies')} value={draft.a4.copies} options={copyOptions} onChange={copies => setDraft(d => ({ ...d, a4: { copies } }))} />
          </div>

          <p className="text-xs font-bold text-secondary leading-relaxed">
            {t('الطباعة بتتم من خلال نافذة الطباعة في المتصفح، فأي طابعة متعرّفة على الجهاز تشتغل. اختار الطابعة من النافذة، واقفل «رؤوس وتذييلات» وخلي الهوامش «بدون». علشان تطبع على طول من غير النافذة، شغّل Chrome بالإعداد --kiosk-printing وهيطبع على الطابعة الافتراضية.',
              'Printing goes through the browser print window, so any printer installed on the device works. Pick the printer there, turn off headers and footers and set margins to none. To print without the window, start Chrome with --kiosk-printing; it prints on the default printer.')}
          </p>
        </div>

        <div className={`${card} lg:sticky lg:top-4`}>
          <h3 className="font-black text-textPrimary">{t('معاينة', 'Preview')}</h3>
          <div className="max-h-[65vh] overflow-auto rounded-2xl bg-background p-3">
            <Preview key={kind} source={source} ar={ar} />
          </div>
          <button type="button" onClick={() => openDocument(source)} className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl border border-primary/30 text-primary font-black text-sm">
            <Printer size={18} />{t('طباعة تجريبية', 'Test print')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrintSettings;
