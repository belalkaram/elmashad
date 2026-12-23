import React, { useEffect, useRef, useState } from 'react';
import './menu.css';

// The page customers open from the QR code. It is loaded on its own (see index.tsx), without the rest of the app,
// so keep its imports to React and its own stylesheet.

interface MenuEntry { id: string; nameAr: string; nameEn: string; price: number; available: boolean; sizes: { nameAr: string; nameEn: string; price: number }[] }
interface Section { key: string; nameAr: string; nameEn: string; items: MenuEntry[] }
interface MenuData { open: boolean; ordering: boolean; nameAr: string; nameEn: string; currency: string; sections: Section[] }

const URL_MENU = '/api/public/qr-menu';
const CACHE_KEY = 'terrea_qr_menu';
const REFRESH_MS = 20_000;
/** The first answer may be the CDN's last copy; by now it has a fresh one. */
const CONFIRM_MS = 2_500;

const readSaved = (): MenuData | null => {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; }
};
const fetchMenu = async (): Promise<MenuData> => {
  const res = await fetch(URL_MENU);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};
/** index.html starts this request before any script has loaded. */
const firstLoad = async (): Promise<MenuData> => {
  const early = (window as { __qrMenu?: Promise<MenuData | null> }).__qrMenu;
  return (early && await early) || fetchMenu();
};

/** Keeps the menu in step with the cashier: out-of-stock items change by themselves. */
function useMenu() {
  const [menu, setMenu] = useState<MenuData | null>(readSaved);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let latest = 0;
    const load = async (request: () => Promise<MenuData>) => {
      const turn = ++latest;
      try {
        const fresh = await request();
        if (!active || turn !== latest) return;
        const json = JSON.stringify(fresh);
        setMenu(prev => (prev && JSON.stringify(prev) === json ? prev : fresh));
        setFailed(false);
        try { localStorage.setItem(CACHE_KEY, json); } catch { /* private mode: nothing to remember */ }
      } catch {
        if (active && turn === latest) setFailed(true);
      }
    };
    const refresh = () => { if (!document.hidden) void load(fetchMenu); };
    void load(firstLoad);
    const confirm = window.setTimeout(refresh, CONFIRM_MS);
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearTimeout(confirm);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return { menu, failed };
}

const Row: React.FC<{ item: MenuEntry; currency: string }> = ({ item, currency }) => (
  <li className={`qm-item ${item.available ? '' : 'is-out'}`}>
    <div className="qm-line">
      <div className="qm-names">
        <span className="qm-ar">{item.nameAr}</span>
        {item.nameEn !== item.nameAr && <span className="qm-en" lang="en" dir="ltr">{item.nameEn}</span>}
      </div>
      {!item.available
        ? <span className="qm-out">غير متاح<span lang="en" dir="ltr">Out of stock</span></span>
        : item.sizes.length === 0 && <span className="qm-price">{item.price} <small>{currency}</small></span>}
    </div>
    {item.available && item.sizes.length > 0 && (
      <ul className="qm-sizes">
        {item.sizes.map((s, i) => (
          <li key={i}>
            <span>{s.nameAr}{s.nameEn && s.nameEn !== s.nameAr && <bdi lang="en"> · {s.nameEn}</bdi>}</span>
            <span className="qm-price">{s.price} <small>{currency}</small></span>
          </li>
        ))}
      </ul>
    )}
  </li>
);

const Notice: React.FC<{ ar: string; en: string }> = ({ ar, en }) => (
  <div className="qm-notice"><p>{ar}</p><p lang="en" dir="ltr">{en}</p></div>
);

const QrMenu: React.FC = () => {
  const { menu, failed } = useMenu();
  const [current, setCurrent] = useState(0);
  const pager = useRef<HTMLDivElement>(null);
  const pages = useRef<(HTMLElement | null)[]>([]);
  const ready = Boolean(menu?.open);

  // Swiping between the pages moves the selected tab with it.
  useEffect(() => {
    if (!ready || !pager.current) return;
    const watcher = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) setCurrent(pages.current.indexOf(e.target as HTMLElement));
    }, { root: pager.current, threshold: 0.6 });
    pages.current.forEach(p => p && watcher.observe(p));
    return () => watcher.disconnect();
  }, [ready]);

  // Right to left: the pages after the first one are at negative offsets.
  const openPage = (i: number) => pager.current?.scrollTo({ left: -i * pager.current.clientWidth, behavior: 'smooth' });

  if (!menu) {
    return failed
      ? <div className="qm" dir="rtl"><Notice ar="تعذر تحميل المنيو. اتأكد من الإنترنت وافتح الصفحة تاني." en="Could not load the menu. Check your connection and reopen the page." /></div>
      : <div className="qm" dir="rtl" aria-busy="true"><div className="qm-wait" /></div>;
  }
  if (!menu.open) {
    return <div className="qm" dir="rtl"><Notice ar="المنيو غير متاح حاليًا" en="The menu is not available right now" /></div>;
  }

  const query = window.location.hash.split('?')[1];
  return (
    <div className="qm" dir="rtl" lang="ar">
      <header className="qm-head">
        <h1>{menu.nameAr}</h1>
        <div className="qm-tabs" role="tablist" aria-label="أقسام المنيو · Menu sections" style={{ '--at': current } as React.CSSProperties}>
          {menu.sections.map((s, i) => (
            <button key={s.key} type="button" role="tab" id={`qm-tab-${s.key}`} aria-controls={`qm-page-${s.key}`} aria-selected={current === i}
              onClick={() => openPage(i)}>
              {s.nameAr}<span lang="en" dir="ltr">{s.nameEn}</span>
            </button>
          ))}
        </div>
      </header>

      <div className="qm-pager" ref={pager}>
        {menu.sections.map((s, i) => (
          <section key={s.key} id={`qm-page-${s.key}`} role="tabpanel" aria-labelledby={`qm-tab-${s.key}`} tabIndex={0} className="qm-page"
            ref={el => { pages.current[i] = el; }}>
            {s.items.length === 0
              ? <Notice ar="قريبًا" en="Coming soon" />
              : <ul className="qm-list">{s.items.map(item => <Row key={item.id} item={item} currency={menu.currency} />)}</ul>}
          </section>
        ))}
      </div>

      {menu.ordering && (
        <a className="qm-order" href={`#/qr/order${query ? `?${query}` : ''}`}>اطلب من موبايلك <span lang="en" dir="ltr">Order now</span></a>
      )}
    </div>
  );
};

export default QrMenu;
