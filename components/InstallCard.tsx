import React, { useEffect, useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { canPromptInstall, INSTALL_CHANGED, isInstalled, isIOS, isMobile, promptInstall } from '../services/pwa';

const DISMISSED_KEY = 'terrea_install_dismissed';

/** Offers the site as an app. Without `dismissible` it is part of a page (the notification settings). */
export const InstallCard: React.FC<{ dismissible?: boolean }> = ({ dismissible = false }) => {
  const [, refresh] = useState(0);
  const [hidden, setHidden] = useState(() => dismissible && localStorage.getItem(DISMISSED_KEY) === '1');

  useEffect(() => {
    const onChange = () => refresh(n => n + 1);
    window.addEventListener(INSTALL_CHANGED, onChange);
    return () => window.removeEventListener(INSTALL_CHANGED, onChange);
  }, []);

  if (hidden || isInstalled() || !(isMobile() || canPromptInstall())) return null;
  if (dismissible && !isMobile()) return null;

  return (
    <div className="relative mb-4 flex items-start gap-3 rounded-3xl border border-primary/30 bg-surface p-4">
      <img src="/icons/icon-192.png" alt="" className="h-12 w-12 shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1 space-y-2 text-sm font-bold text-textPrimary">
        <p className="pl-8 font-black">ثبّت Terrèa على شاشتك الرئيسية</p>
        {canPromptInstall() ? (
          <button onClick={() => void promptInstall()} className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-black text-white">
            <Download size={16} /> تثبيت التطبيق
          </button>
        ) : isIOS() ? (
          <ol className="space-y-1.5 text-xs leading-relaxed text-secondary">
            <li className="flex items-center gap-1.5">1. اضغط زرار المشاركة <Share size={15} className="shrink-0 text-primary" /> (ممكن تلاقيه جوه قائمة ⋯)</li>
            <li className="flex items-center gap-1.5">2. اختار «إضافة إلى الشاشة الرئيسية» <SquarePlus size={15} className="shrink-0 text-primary" /></li>
            <li>3. افتح Terrèa من الأيقونة الجديدة وسجّل دخولك منها</li>
          </ol>
        ) : (
          <p className="text-xs leading-relaxed text-secondary">من قائمة المتصفح ⋮ اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</p>
        )}
      </div>
      {dismissible && (
        <button
          aria-label="إخفاء"
          onClick={() => { localStorage.setItem(DISMISSED_KEY, '1'); setHidden(true); }}
          className="absolute left-2 top-2 flex w-10 items-center justify-center text-secondary"
        >
          <X size={18} />
        </button>
      )}
    </div>
  );
};
