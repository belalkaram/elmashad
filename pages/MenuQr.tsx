// منيو العملاء: لينك صفحة المنيو وكود الـQR بتاعه، للعرض على الشاشة أو للطباعة
import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, ExternalLink, Maximize2, Printer, X } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { notify } from '../store/toastStore';
import { printMenuQr } from '../utils/printService';

const button = 'min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-2xl text-sm font-black border';

const MenuQr: React.FC = () => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const { settings } = useData();
  const code = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const link = `${window.location.origin}/#/qr`;

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  const copy = () => navigator.clipboard.writeText(link)
    .then(() => notify.success(t('اتنسخ اللينك', 'Link copied')))
    .catch(() => notify.error(t('تعذر النسخ، حدد اللينك وانسخه', 'Could not copy. Select the link instead.')));

  // The printed code is the drawing on screen, so both always open the same address.
  const print = (paper: 'a4' | 'thermal') => {
    const svg = code.current?.querySelector('svg');
    if (svg) printMenuQr({ settings, link, svg: svg.outerHTML, paper });
  };

  return (
    <div className="max-w-md mx-auto space-y-4 pb-12 font-cairo text-center">
      <h2 className="text-2xl font-black text-textPrimary">{t('منيو العملاء (QR)', 'Customer menu (QR)')}</h2>
      <p className="text-secondary text-sm font-bold">{t('العميل يصوّر الكود بموبايله فيفتح المنيو.', 'Customers scan the code to open the menu.')}</p>

      <div className="bg-surface p-5 rounded-3xl border border-cardAccent space-y-4">
        <div ref={code} className="bg-white rounded-2xl p-2 mx-auto max-w-[280px]">
          <QRCodeSVG value={link} level="M" marginSize={2} size={512} className="w-full h-auto" title={t('كود QR للمنيو', 'Menu QR code')} />
        </div>
        <a href={link} target="_blank" rel="noreferrer" dir="ltr" className="block break-all text-primary font-black text-sm underline select-all">{link}</a>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={copy} className={`${button} bg-background text-textPrimary border-cardAccent`}><Copy size={18} />{t('نسخ اللينك', 'Copy link')}</button>
          <a href={link} target="_blank" rel="noreferrer" className={`${button} bg-background text-textPrimary border-cardAccent`}><ExternalLink size={18} />{t('فتح المنيو', 'Open menu')}</a>
        </div>
        <button type="button" onClick={() => setFull(true)} className={`${button} w-full bg-primary text-background border-primary`}><Maximize2 size={18} />{t('عرض الكود على الشاشة كلها', 'Show full screen')}</button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => print('a4')} className={`${button} text-primary border-primary/30`}><Printer size={18} />{t('طباعة A4', 'Print A4')}</button>
          <button type="button" onClick={() => print('thermal')} className={`${button} text-primary border-primary/30`}><Printer size={18} />{t('طابعة الإيصالات', 'Receipt printer')}</button>
        </div>
      </div>

      {full && (
        <div className="fixed inset-0 z-[300] bg-white text-black flex flex-col items-center justify-center gap-4 p-6" role="dialog" aria-modal="true" aria-label={t('كود المنيو', 'Menu code')}>
          <button type="button" autoFocus onClick={() => setFull(false)} aria-label={t('إغلاق', 'Close')} className="absolute top-4 left-4 w-12 h-12 flex items-center justify-center rounded-2xl border border-gray-300"><X size={24} /></button>
          <p className="text-3xl font-black">{settings.restaurantNameAr}</p>
          <QRCodeSVG value={link} level="M" marginSize={2} size={512} style={{ width: 'min(80vw, 65vh)', height: 'auto' }} />
          <p className="text-2xl font-black">صوّر الكود وشوف المنيو</p>
        </div>
      )}
    </div>
  );
};

export default MenuQr;
