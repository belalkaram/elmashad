
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LogOut, Menu as MenuIcon, X, PanelLeftClose, PanelLeft, Search, Sun, Moon, KeyRound, ShieldCheck
} from 'lucide-react';
import { api } from '../services/api';
import { notify } from '../store/toastStore';
import { useLanguage } from '../context/LanguageContext';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { usePermissions } from '../security/usePermissions';
import { moduleIcon } from './moduleIcons';
import { Button, Input } from './ui/Atoms';
import { Modal } from './ui/Modal';
import { SyncQueueControl } from './SyncQueueControl';
import { executeShiftClose } from '../core/shiftCloseFlow.mjs';

interface SubMenuItem {
  path: string;
  labelAr: string;
  labelEn: string;
  icon: any;
}

interface MenuItem {
  id: string;
  labelAr: string;
  labelEn: string;
  icon: any;
  path?: string;
  subItems?: SubMenuItem[];
  color?: string;
}

interface MenuGroup {
  id: string;
  labelAr?: string;
  labelEn?: string;
  items: MenuItem[];
}

// Command Menu
const CommandMenu = ({ isOpen, onClose, menuStructure }: { isOpen: boolean; onClose: () => void; menuStructure: MenuItem[] }) => {
  const { language } = useLanguage();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const allRoutes = useMemo(() => {
    const routes: { label: string; en: string; path: string; icon: any }[] = [];
    menuStructure.forEach(menu => {
      if (menu.subItems) {
        menu.subItems.forEach(sub => routes.push({ label: sub.labelAr, en: sub.labelEn, path: sub.path, icon: sub.icon }));
      } else if (menu.path) {
        routes.push({ label: menu.labelAr, en: menu.labelEn, path: menu.path, icon: menu.icon });
      }
    });
    return routes;
  }, [menuStructure]);

  const filtered = allRoutes.filter(r =>
    r.label.includes(search) || r.en.toLowerCase().includes(search.toLowerCase())
  );

  useEffect(() => {
    if (isOpen) { setSearch(''); setTimeout(() => inputRef.current?.focus(), 100); }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-start justify-center pt-[15vh] p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="bg-surface w-full max-w-xl rounded-[32px] border border-cardAccent shadow-2xl relative z-10 overflow-hidden">
        <div className="p-6 border-b border-cardAccent flex items-center gap-4 bg-background/20">
          <Search className="text-secondary" size={20} />
          <input ref={inputRef} className="bg-transparent border-none outline-none text-textPrimary w-full font-bold text-lg placeholder:text-secondary/30"
            placeholder={language === 'ar' ? 'ابحث عن وظيفة...' : 'Search function...'}
            value={search} onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && filtered.length > 0) { navigate(filtered[0].path); onClose(); } if (e.key === 'Escape') onClose(); }} />
          <div className="px-2 py-1 bg-cardAccent rounded-lg text-[10px] text-secondary font-black border border-cardAccent uppercase">Esc</div>
        </div>
        <div className="p-2 max-h-[60vh] overflow-y-auto">
          {filtered.slice(0, 10).map(r => (
            <button key={r.path} onClick={() => { navigate(r.path); onClose(); }}
              className="w-full flex items-center justify-between p-4 hover:bg-background rounded-2xl transition-all group">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-background rounded-xl text-secondary group-hover:text-primary transition-colors border border-cardAccent">
                  <r.icon size={20} />
                </div>
                <span className="font-black text-textPrimary">{language === 'ar' ? r.label : r.en}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

// Collapsible Menu Item
const CollapsibleMenuItem = ({ menu, isCollapsed, language, onNavigate, expandedMenus, toggleMenu }: {
  menu: MenuItem; isCollapsed: boolean; language: string; onNavigate: () => void;
  expandedMenus: string[]; toggleMenu: (id: string) => void;
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const isActive = menu.subItems?.some(sub => location.pathname.startsWith(sub.path)) ||
    (menu.path && (location.pathname === menu.path || (menu.path === '/' && location.pathname === '/')));

  const handleClick = () => {
    if (menu.subItems && menu.subItems.length > 0) {
      navigate(menu.subItems[0].path);
      onNavigate();
    } else if (menu.path) {
      navigate(menu.path); onNavigate();
    }
  };

  return (
    <div className="mx-3 mb-0.5">
      {!menu.subItems && (
        <button
          onClick={handleClick}
          className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-200 group relative
            ${isActive ? 'bg-primary/10 text-primary' : 'text-secondary hover:text-textPrimary hover:bg-cardAccent'}
            ${isCollapsed ? 'justify-center px-0' : ''}`}
          title={isCollapsed ? (language === 'ar' ? menu.labelAr : menu.labelEn) : ''}
        >
          <menu.icon size={21} className="transition-transform group-hover:scale-110 shrink-0" />
          {!isCollapsed && (
            <span className="font-bold text-[14px] whitespace-nowrap flex-1 text-right">
              {language === 'ar' ? menu.labelAr : menu.labelEn}
            </span>
          )}
          {isActive && !isCollapsed && (
            <div className="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-primary rounded-l-full" />
          )}
        </button>
      )}

      {menu.subItems && !isCollapsed && (
        <>
          <div className="text-[11px] font-black text-secondary/60 uppercase px-4 py-2 mt-1">
            {language === 'ar' ? menu.labelAr : menu.labelEn}
          </div>
          <div className="space-y-0.5">
            {menu.subItems.map(sub => {
              const isSubActive = location.pathname === sub.path || location.pathname.startsWith(sub.path + '/');
              return (
                <NavLink
                  key={sub.path}
                  to={sub.path}
                  onClick={onNavigate}
                  className={`min-h-[40px] flex items-center gap-3 px-4 py-2 rounded-xl transition-all text-[13px] mx-2 relative
                    ${isSubActive ? 'bg-primary/10 text-primary font-bold' : 'text-secondary hover:text-textPrimary hover:bg-cardAccent'}`}
                >
                  <sub.icon size={18} className="shrink-0" />
                  <span className="whitespace-nowrap flex-1 text-right">{language === 'ar' ? sub.labelAr : sub.labelEn}</span>
                  {isSubActive && (
                    <div className="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-primary rounded-l-full" />
                  )}
                </NavLink>
              );
            })}
          </div>
        </>
      )}

      {menu.subItems && isCollapsed && (
        <button
          onClick={() => {
            navigate(menu.subItems![0].path);
            onNavigate();
          }}
          className={`w-full min-h-[44px] flex items-center justify-center px-0 py-2.5 rounded-xl transition-all duration-200 group
            ${isActive ? 'bg-primary/10 text-primary' : 'text-secondary hover:text-textPrimary hover:bg-cardAccent'}`}
          title={language === 'ar' ? menu.labelAr : menu.labelEn}
        >
          <menu.icon size={21} className="transition-transform group-hover:scale-110 shrink-0" />
        </button>
      )}
    </div>
  );
};

const Layout: React.FC = () => {
  const { language, setLanguage } = useLanguage();
  const { settings, activeShift, closeShift } = useData();
  const { logout, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { navGroups, roleLabelAr, roleLabelEn, ownShiftOnly } = usePermissions();
  const location = useLocation();
  const navigate = useNavigate();

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === 'true');
  const [expandedMenus, setExpandedMenus] = useState<string[]>([]);
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [closingBalance, setClosingBalance] = useState('');
  const [isClosingShift, setIsClosingShift] = useState(false);
  const [closeShiftError, setCloseShiftError] = useState('');
  const [closeSummary, setCloseSummary] = useState<Awaited<ReturnType<typeof closeShift>>>(null);
  const [showPassModal, setShowPassModal] = useState(false);
  const [passForm, setPassForm] = useState({ current: '', next: '', confirm: '' });
  const [passBusy, setPassBusy] = useState(false);

  const visibleMenuGroups = useMemo<MenuGroup[]>(() => navGroups.map(group => ({
    id: group.id,
    labelAr: group.id === 'main' ? undefined : group.labelAr,
    labelEn: group.id === 'main' ? undefined : group.labelEn,
    items: group.items.map(page => ({
      id: page.id, path: page.path, labelAr: page.labelAr, labelEn: page.labelEn, icon: moduleIcon(page.icon),
    })),
  })), [navGroups]);

  const visibleMenuStructure = useMemo(() => visibleMenuGroups.flatMap(g => g.items), [visibleMenuGroups]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); setIsCommandOpen(p => !p); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => { localStorage.setItem('sidebarCollapsed', isCollapsed.toString()); }, [isCollapsed]);

  useEffect(() => {
    const current = visibleMenuStructure.find(m => m.subItems?.some(s => location.pathname.startsWith(s.path)));
    if (current && !expandedMenus.includes(current.id)) setExpandedMenus(prev => [...prev, current.id]);
  }, [location.pathname, visibleMenuStructure, expandedMenus]);

  const toggleMenu = (menuId: string) =>
    setExpandedMenus(prev => prev.includes(menuId) ? prev.filter(id => id !== menuId) : [...prev, menuId]);

  const getPageTitle = () => {
    for (const menu of visibleMenuStructure) {
      if (menu.subItems) {
        const sub = menu.subItems.find(s => location.pathname.startsWith(s.path));
        if (sub) return language === 'ar' ? sub.labelAr : sub.labelEn;
      }
      if (menu.path && location.pathname === menu.path) return language === 'ar' ? menu.labelAr : menu.labelEn;
    }
    return language === 'ar' ? 'لوحة التحكم' : 'Dashboard';
  };

  const roleLabel = { ar: roleLabelAr, en: roleLabelEn };

  const handleLogoutClick = () => {
    if (ownShiftOnly && activeShift) {
      setClosingBalance('');
      setCloseShiftError('');
      setShowCloseShiftModal(true);
      return;
    }

    logout();
  };

  const handleCloseShiftAndLogout = async () => {
    setCloseShiftError('');
    await executeShiftClose({
      rawBalance: closingBalance,
      isSubmitting: isClosingShift,
      setIsSubmitting: setIsClosingShift,
      closeShift,
      ar: language === 'ar',
      onEmptyError: msg => {
        setCloseShiftError(msg);
        notify.error(msg);
      },
      onError: msg => {
        setCloseShiftError(msg);
        notify.error(msg);
      },
      onSuccess: summary => {
        setShowCloseShiftModal(false);
        setClosingBalance('');
        setCloseShiftError('');
        if (summary) setCloseSummary(summary);
      },
      onLogout: logout,
    });
  };

  return (
    <div className="flex h-screen bg-background text-textPrimary font-cairo overflow-hidden relative">
      <CommandMenu isOpen={isCommandOpen} onClose={() => setIsCommandOpen(false)} menuStructure={visibleMenuStructure} />

      {isSidebarOpen && <div className="fixed inset-0 bg-black/50 z-40 md:hidden backdrop-blur-sm" onClick={() => setIsSidebarOpen(false)} />}

      {/* Sidebar */}
      <aside
        aria-hidden={!isSidebarOpen && window.innerWidth < 768}
        className={`dark-chrome fixed inset-y-0 right-0 z-50 bg-surface border-l border-cardAccent flex flex-col shadow-2xl transition-all duration-300 md:static md:translate-x-0
          ${isSidebarOpen ? 'translate-x-0' : 'translate-x-full'}`}
        style={{ width: isCollapsed ? '5.25rem' : '16.5rem', minWidth: isCollapsed ? '5.25rem' : '16.5rem' }}
        role="navigation"
      >
        {/* Sidebar Header */}
        <div className={`h-16 flex items-center border-b border-cardAccent shrink-0 ${isCollapsed ? 'justify-center' : 'justify-between px-4'}`}>
          <div className="flex items-center gap-3">
            <img src="/terrea-logo.jpg" alt="Terrèa" className="w-11 h-11 rounded-xl object-cover border border-cardAccent shadow-md shrink-0" />
            {!isCollapsed && (
              <div className="min-w-0">
                <h1 className="font-black text-sm text-textPrimary truncate max-w-[130px]">
                  {language === 'ar' ? settings.restaurantNameAr : settings.restaurantNameEn}
                </h1>
                <p className="text-[10px] text-secondary font-bold uppercase tracking-widest">Terrèa POS</p>
              </div>
            )}
          </div>
          {!isCollapsed && (
            <button className="md:hidden p-1.5 text-secondary hover:text-textPrimary" onClick={() => setIsSidebarOpen(false)}>
              <X size={20} />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 py-2 overflow-y-auto no-scrollbar">
          {visibleMenuGroups.map((group, groupIndex) => (
            <div key={group.id}>
              {!isCollapsed && group.labelAr && (
                <div className="px-4 pt-3 pb-1">
                  <h3 className="text-[9px] font-black uppercase tracking-widest text-secondary/40">
                    {language === 'ar' ? group.labelAr : group.labelEn}
                  </h3>
                </div>
              )}
              {group.items.map(menu => (
                <CollapsibleMenuItem
                  key={menu.id}
                  menu={menu}
                  isCollapsed={isCollapsed}
                  language={language}
                  onNavigate={() => setIsSidebarOpen(false)}
                  expandedMenus={expandedMenus}
                  toggleMenu={toggleMenu}
                />
              ))}
              {groupIndex < visibleMenuGroups.length - 1 && !isCollapsed && (
                <div className="mx-4 my-1.5">
                  <div className="h-px bg-cardAccent/50" />
                </div>
              )}
            </div>
          ))}
        </nav>

        {/* Password & Logout */}
        <div className={`p-3 border-t border-cardAccent space-y-2 ${isCollapsed ? 'flex flex-col items-center space-y-2' : ''}`}>
          <button onClick={() => setShowPassModal(true)}
            title={language === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}
            className={`h-11 flex items-center justify-center gap-2.5 px-3 w-full bg-background text-secondary hover:text-primary rounded-xl transition-all text-sm font-black border border-cardAccent ${isCollapsed ? 'px-0 w-11 h-11' : ''}`}>
            <KeyRound size={19} className="shrink-0" />
            {!isCollapsed && <span>{language === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}</span>}
          </button>
          <button onClick={handleLogoutClick}
            className={`h-11 flex items-center justify-center gap-2.5 px-3 w-full bg-background text-red-500 hover:bg-red-500/10 rounded-xl transition-all text-sm font-black border border-cardAccent ${isCollapsed ? 'px-0 w-11 h-11' : ''}`}>
            <LogOut size={19} className="shrink-0" />
            {!isCollapsed && <span>{language === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden">
        {/* Top Header */}
        <header className="h-16 flex items-center justify-between px-4 sm:px-6 bg-surface dark-chrome z-30 shrink-0 border-b border-cardAccent">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button className="md:hidden h-10 w-10 flex items-center justify-center text-textPrimary bg-background rounded-xl border border-cardAccent shrink-0" onClick={() => setIsSidebarOpen(true)}>
              <MenuIcon size={20} />
            </button>
            <button onClick={() => setIsCollapsed(!isCollapsed)}
              className="hidden md:flex h-10 w-10 items-center justify-center text-secondary bg-background rounded-xl border border-cardAccent hover:text-primary transition-colors shrink-0">
              {isCollapsed ? <PanelLeft size={20} /> : <PanelLeftClose size={20} />}
            </button>
            <h2 className="text-lg sm:text-xl font-black text-textPrimary truncate max-w-[160px] sm:max-w-[400px] md:max-w-none" aria-live="polite">{getPageTitle()}</h2>
            <button onClick={() => setIsCommandOpen(true)}
              className="hidden lg:flex h-10 items-center gap-2.5 px-3.5 bg-background border border-cardAccent rounded-xl text-secondary hover:text-textPrimary transition-all shrink-0">
              <Search size={18} />
              <span className="text-xs font-black uppercase">Ctrl+K</span>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="hidden xl:flex h-10 items-center gap-2 px-3.5 bg-background rounded-xl border border-cardAccent text-xs font-black text-primary whitespace-nowrap">
              <ShieldCheck size={18} />
              <span>{language === 'ar' ? roleLabel.ar : roleLabel.en}</span>
            </div>
            <SyncQueueControl compact />
            <button onClick={toggleTheme} className="h-10 w-10 flex items-center justify-center rounded-xl bg-background text-secondary hover:text-primary transition-colors border border-cardAccent shrink-0">
              {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <button onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')} className="h-10 min-w-[40px] px-2.5 flex items-center justify-center rounded-xl bg-background text-secondary hover:text-primary transition-colors border border-cardAccent shrink-0">
              <span className="text-xs font-black uppercase">{language === 'en' ? 'AR' : 'EN'}</span>
            </button>
            <div className="h-10 flex items-center gap-2.5 bg-background px-3 rounded-xl border border-cardAccent shrink-0">
              <div className="hidden sm:block text-right">
                <p className="text-xs font-black text-textPrimary leading-tight">{user || 'Admin'}</p>
                <p className="text-[10px] text-secondary font-bold leading-tight">{language === 'ar' ? roleLabel.ar : roleLabel.en}</p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center text-primary font-black border border-primary/20 shrink-0 text-sm">
                {user ? user.charAt(0).toUpperCase() : 'A'}
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-x-auto md:overflow-x-hidden overflow-y-auto p-3 sm:p-4 md:p-6 custom-scrollbar">
          <Outlet />
        </main>
      </div>

      {showCloseShiftModal && activeShift && (
        <Modal isOpen onClose={() => { if (!isClosingShift) { setShowCloseShiftModal(false); setCloseShiftError(''); } }}>
          <Modal.Header title="إغلاق الوردية" subtitle={`وردية: ${activeShift.userName}`} />
          <Modal.Body>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-black text-secondary uppercase block mb-1.5">العهدة الفعلية عند الإغلاق</label>
                <Input
                  autoFocus
                  type="number"
                  value={closingBalance}
                  disabled={isClosingShift}
                  onChange={e => { setClosingBalance(e.target.value); if (closeShiftError) setCloseShiftError(''); }}
                  className="h-12 text-base text-center font-black"
                  placeholder="أدخل قيمة العهدة"
                />
              </div>
              {closeShiftError && (
                <p className="text-xs font-bold text-red-500 text-center" role="alert">{closeShiftError}</p>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-2 w-full">
              <Button variant="outline" disabled={isClosingShift} onClick={() => { setShowCloseShiftModal(false); setCloseShiftError(''); }}>إلغاء</Button>
              <Button variant="danger" disabled={isClosingShift} onClick={handleCloseShiftAndLogout}>
                {isClosingShift ? 'جاري الإغلاق...' : 'إغلاق الوردية وتسجيل الخروج'}
              </Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {closeSummary && (
        <Modal isOpen onClose={() => { setCloseSummary(null); logout(); }}>
          <Modal.Header title="تقرير إغلاق الوردية" subtitle={`وردية: ${closeSummary.userName}`} />
          <Modal.Body>
            <div className="space-y-2 text-sm">
              {[
                ['رصيد البداية', closeSummary.startBalance],
                ['مبيعات نقدي', closeSummary.cashSales],
                ['مبيعات InstaPay', closeSummary.instapaySales],
                ['مبيعات آجل', closeSummary.creditSales],
                ['التحصيلات', closeSummary.collections],
                ['المصروفات', closeSummary.expenses],
                ['المرتجعات / الملغي', closeSummary.voids],
                ['الرصيد المتوقع', closeSummary.expectedBalance ?? 0],
                ['الرصيد الفعلي', closeSummary.endBalance ?? 0],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex justify-between items-center bg-background px-3 py-2 rounded-xl border border-cardAccent font-bold">
                  <span className="text-secondary">{label}</span>
                  <span className="text-textPrimary">{Number(val || 0).toFixed(2)} {language === 'ar' ? settings.currencyAr : settings.currencyEn}</span>
                </div>
              ))}
              {(() => {
                const variance = Number((closeSummary as any).variance ?? ((closeSummary.endBalance ?? 0) - (closeSummary.expectedBalance ?? 0)));
                return (
                  <div className={`flex justify-between items-center px-3 py-2.5 rounded-xl border font-black ${variance < 0 ? 'bg-red-500/10 border-red-500/30 text-red-500' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'}`}>
                    <span>العجز / الزيادة</span>
                    <span>{variance.toFixed(2)} {language === 'ar' ? settings.currencyAr : settings.currencyEn}</span>
                  </div>
                );
              })()}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button className="w-full" onClick={() => { setCloseSummary(null); logout(); }}>تسجيل الخروج</Button>
          </Modal.Footer>
        </Modal>
      )}

      {showPassModal && (
        <Modal isOpen onClose={() => setShowPassModal(false)}>
          <Modal.Header title="تغيير كلمة المرور" />
          <Modal.Body>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-black text-secondary uppercase block mb-1">كلمة المرور الحالية</label>
                <Input type="password" value={passForm.current} onChange={e => setPassForm(p => ({ ...p, current: e.target.value }))} />
              </div>
              <div>
                <label className="text-[10px] font-black text-secondary uppercase block mb-1">كلمة المرور الجديدة</label>
                <Input type="password" value={passForm.next} onChange={e => setPassForm(p => ({ ...p, next: e.target.value }))} />
              </div>
              <div>
                <label className="text-[10px] font-black text-secondary uppercase block mb-1">تأكيد كلمة المرور</label>
                <Input type="password" value={passForm.confirm} onChange={e => setPassForm(p => ({ ...p, confirm: e.target.value }))} />
              </div>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-2 w-full">
              <Button variant="outline" onClick={() => setShowPassModal(false)}>إلغاء</Button>
              <Button disabled={passBusy} onClick={async () => {
                if (!passForm.current || !passForm.next) { notify.error('أدخل كلمة المرور الحالية والجديدة'); return; }
                if (passForm.next !== passForm.confirm) { notify.error('كلمات المرور غير متطابقة'); return; }
                setPassBusy(true);
                try {
                  await api.auth.changePassword(passForm.current, passForm.next);
                  notify.success('تم تغيير كلمة المرور بنجاح');
                  setPassForm({ current: '', next: '', confirm: '' });
                  setShowPassModal(false);
                } catch (err: any) {
                  notify.error(err?.message || 'تعذر تغيير كلمة المرور');
                } finally {
                  setPassBusy(false);
                }
              }}>حفظ</Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}
    </div>
  );
};

export default Layout;
