
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { LanguageProvider } from './context/LanguageContext';
import { DataProvider } from './context/DataContext';
import { useData } from './context/DataContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { FeaturesProvider, useFeatures } from './context/FeaturesContext';
import { useLanguage } from './context/LanguageContext';
import { usePermissions } from './security/usePermissions';
import { PAGES } from './core/modules.mjs';
import { DocumentViewer } from './components/DocumentViewer';
import { ToastContainer } from './components/ui/ToastContainer';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import Layout from './components/Layout';
import { AlertTriangle, RefreshCw, WifiOff, ShieldAlert, Lock, PowerOff } from 'lucide-react';

import Login from './pages/Login';

function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('importing a module script failed') ||
    msg.includes('chunkloaderror') ||
    msg.includes('error loading dynamically imported module')
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(importer: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (isChunkLoadError(err) && typeof window !== 'undefined' && navigator.onLine) {
        try {
          const last = Number(sessionStorage.getItem('terrea_chunk_reload') || 0);
          if (Date.now() - last > 15000) {
            sessionStorage.setItem('terrea_chunk_reload', String(Date.now()));
            window.location.reload();
            return await new Promise<{ default: T }>(() => {});
          }
        } catch { /* ignore storage errors */ }
      }
      if (isChunkLoadError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        throw new Error('تعذر تحميل هذه الصفحة بسبب انقطاع الاتصال بالإنترنت أو وجود تحديث جديد للنظام. تأكد من الاتصال ثم اضغط إعادة المحاولة.');
      }
      throw err;
    }
  });
}

import Dashboard from './pages/Dashboard';
import POS from './pages/POS';
import Categories from './pages/Categories';
import Menu from './pages/Menu';
import Customers from './pages/Customers';
import Suppliers from './pages/Suppliers';
import Sales from './pages/Sales';
import Inventory from './pages/Inventory';
import StockMovement from './pages/Inventory/StockMovement';
import StockShortage from './pages/Inventory/StockShortage';
import Settings from './pages/Settings';
import SystemSettings from './pages/Settings/SystemSettings';
import PrintSettings from './pages/Settings/PrintSettings';
import MenuQr from './pages/MenuQr';
import NotificationSettings from './pages/Settings/NotificationSettings';
import UserManagement from './pages/Settings/UserManagement';
import Shifts from './pages/Shifts';
import Reports from './pages/Reports';
import PlayStation from './pages/Gaming/PlayStation';
import Billiard from './pages/Gaming/Billiard';
import AuditLogs from './pages/admin/AuditLogs';
import Tables from './pages/Tables';
import Kitchen from './pages/Kitchen';
import Purchases from './pages/Purchases';
import Warehouses from './pages/Warehouses';
import Treasury from './pages/Treasury';
import Employees from './pages/Employees';
import Loyalty from './pages/Loyalty';

const CustomerOrderPage = lazyWithRetry(() => import('./pages/CustomerOrder').then(m => ({ default: m.CustomerOrderPage })));
const QrMenu = lazyWithRetry(() => import('./pages/QrMenu'));
const SuperAdminApp = lazyWithRetry(() => import('./pages/superadmin/SuperAdminApp'));

// Screen for every sidebar page in core/modules.mjs; paths, names and access come from the registry.
const SCREENS: Record<string, React.ComponentType> = {
  dashboard: Dashboard,
  pos: POS,
  shifts: Shifts,
  reports: Reports,
  tables: Tables,
  kitchen: Kitchen,
  menu: Menu,
  categories: Categories,
  customers: Customers,
  loyalty: Loyalty,
  suppliers: Suppliers,
  'sales-invoices': Sales,
  purchases: Purchases,
  inventory: Inventory,
  'stock-movement': StockMovement,
  'stock-shortage': StockShortage,
  warehouses: Warehouses,
  playstation: PlayStation,
  billiard: Billiard,
  treasury: Treasury,
  employees: Employees,
  'system-settings': SystemSettings,
  'print-settings': PrintSettings,
  'menu-qr': MenuQr,
  users: UserManagement,
  notifications: NotificationSettings,
  audit: AuditLogs,
};

// Older addresses that still open a registry page.
const EXTRA_ROUTES: { path: string; pageId: string; Screen: React.ComponentType }[] = [
  { path: 'invoices', pageId: 'sales-invoices', Screen: Sales },
  { path: 'sales', pageId: 'sales-invoices', Screen: Sales },
  { path: 'settings', pageId: 'system-settings', Screen: Settings },
];

const ProtectedRoute = () => {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace />;
};

/** Opens a screen only if the super admin left its page on and the user's role may see it. */
const FeaturePage: React.FC<{ pageId: string; children: React.ReactNode }> = ({ pageId, children }) => {
  const { isOn } = useFeatures();
  const { canOpen, homePath } = usePermissions();
  if (canOpen(pageId)) {
    return (
      <Suspense fallback={<div className="p-8 text-center text-secondary font-bold">جاري التحميل...</div>}>
        {children}
      </Suspense>
    );
  }
  if (pageId === 'dashboard' && homePath && homePath !== '/') {
    // Sign-in lands here: send people without a dashboard to the first page they can use.
    return <Navigate to={homePath} replace />;
  }
  return isOn(`page:${pageId}`) ? <AccessDenied /> : <FeatureDisabled />;
};

/** The cashier screen fills the window; every other page sits inside the sidebar layout. */
const AppShell = () => {
  const { pathname } = useLocation();
  const { activeShift } = useData();
  const { canOpen, ownShiftOnly } = usePermissions();
  const warnOnClose = ownShiftOnly && Boolean(activeShift);

  // Staff with ownShiftOnly should close their shift before closing the tab.
  useEffect(() => {
    if (!warnOnClose) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [warnOnClose]);

  return pathname === '/pos' && canOpen('pos') ? <Outlet /> : <Layout />;
};

function friendlyErrorMessage(err: Error): string {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  if (
    isChunkLoadError(err) ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed')
  ) {
    return typeof navigator !== 'undefined' && !navigator.onLine
      ? 'لا يوجد اتصال بالإنترنت حاليًا. أعد الاتصال ثم اضغط إعادة المحاولة.'
      : 'تعذر تحميل هذه الصفحة بسبب تحديث جديد للنظام أو ضعف الاتصال. اضغط إعادة المحاولة أو إعادة تحميل الصفحة.';
  }
  return msg || 'حدث خطأ غير متوقع أثناء عرض الصفحة.';
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  private handleHashChange = () => {
    if (this.state.error) {
      this.setState({ error: null });
    }
  };
  componentDidMount() {
    window.addEventListener('hashchange', this.handleHashChange);
  }
  componentWillUnmount() {
    window.removeEventListener('hashchange', this.handleHashChange);
  }
  render() {
    if (!this.state.error) return this.props.children;
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    return (
      <div className="min-h-screen bg-background text-textPrimary flex items-center justify-center p-6 font-cairo">
        <div className="bg-surface border border-cardAccent rounded-3xl p-8 max-w-lg text-center shadow-2xl">
          {isOffline ? (
            <WifiOff className="mx-auto text-amber-500 mb-4" size={40} />
          ) : (
            <AlertTriangle className="mx-auto text-red-500 mb-4" size={40} />
          )}
          <h1 className="text-2xl font-black mb-2">
            {isOffline ? 'انقطع الاتصال بالإنترنت' : 'تعذر تحميل الصفحة'}
          </h1>
          <p className="text-secondary text-sm font-bold mb-6 leading-relaxed">
            {friendlyErrorMessage(this.state.error)}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => this.setState({ error: null })}
              className="bg-surface border border-cardAccent text-textPrimary px-5 py-3 rounded-xl font-black hover:border-primary transition-colors"
            >
              إعادة المحاولة
            </button>
            <button
              onClick={() => window.location.reload()}
              className="bg-primary text-white px-5 py-3 rounded-xl font-black shadow-lg"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      </div>
    );
  }
}

const AccessDenied = () => (
  <div className="min-h-[60vh] flex items-center justify-center p-6">
    <div className="bg-surface border border-cardAccent rounded-2xl p-8 max-w-lg text-center">
      <ShieldAlert className="mx-auto text-orange-400 mb-4" size={36} />
      <h1 className="text-2xl font-black mb-2">غير مصرح بالدخول</h1>
      <p className="text-secondary text-sm">الحساب الحالي لا يملك صلاحية فتح هذه الصفحة.</p>
    </div>
  </div>
);

const FeatureDisabled = () => {
  const { language } = useLanguage();
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="bg-surface border border-cardAccent rounded-2xl p-8 max-w-lg text-center">
        <Lock className="mx-auto text-secondary mb-4" size={36} />
        <h1 className="text-2xl font-black mb-2">{language === 'ar' ? 'القسم ده مقفول' : 'This section is disabled'}</h1>
        <p className="text-secondary text-sm">{language === 'ar' ? 'إدارة النظام قفلت القسم ده. تواصل معاها لو محتاج تفعّله.' : 'The system administrator disabled this section. Contact them to enable it.'}</p>
      </div>
    </div>
  );
};

/** Covers the whole cafe app while the store is suspended or its trial is over. */
const StoreGate = () => {
  const { store } = useFeatures();
  const { language } = useLanguage();
  const ar = language === 'ar';
  if (store.open) return <Outlet />;
  return (
    <div className="min-h-screen bg-background text-textPrimary flex items-center justify-center p-6">
      <div className="bg-surface border border-cardAccent rounded-2xl p-8 max-w-lg text-center">
        <PowerOff className="mx-auto text-orange-400 mb-4" size={36} />
        <h1 className="text-2xl font-black mb-2">
          {store.reason === 'trial_expired'
            ? (ar ? 'انتهت الفترة التجريبية' : 'The trial period has ended')
            : (ar ? 'النظام موقوف مؤقتًا' : 'The system is suspended')}
        </h1>
        <p className="text-secondary text-sm">
          {store.message || (ar ? 'تواصل مع مسؤول النظام لإعادة التشغيل. بياناتك محفوظة.' : 'Contact the system administrator to resume. Your data is safe.')}
        </p>
      </div>
    </div>
  );
};

const NotFound = () => (
  <div className="min-h-screen bg-background text-textPrimary flex items-center justify-center p-6">
    <div className="bg-surface border border-cardAccent rounded-2xl p-8 max-w-lg text-center">
      <AlertTriangle className="mx-auto text-primary mb-4" size={36} />
      <h1 className="text-2xl font-black mb-2">الصفحة غير موجودة</h1>
      <p className="text-secondary text-sm mb-5">الرابط المطلوب غير موجود داخل النظام.</p>
      <a href="#/" className="inline-block bg-primary text-background px-5 py-3 rounded-xl font-black">العودة للرئيسية</a>
    </div>
  </div>
);

const DataStatusGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const { isLoading: isLoadingData, loadError, isUsingOfflineData, refreshData, syncStatus } = useData();
  const { ready } = useFeatures();
  const isLoading = isLoadingData || !ready;
  const hasPendingOfflineWrites = syncStatus.pendingCount > 0;
  const isPos = pathname === '/pos';
  const shouldShowOfflineWriteNotice = !isPos && (!syncStatus.online || hasPendingOfflineWrites);
  if (isLoading) {
    return (
      <div className="min-h-screen bg-background text-textPrimary flex items-center justify-center">
        <div className="text-center">
          <RefreshCw className="animate-spin mx-auto text-primary mb-3" size={32} />
          <p className="font-black">جاري تحميل البيانات من قاعدة البيانات...</p>
        </div>
      </div>
    );
  }
  return (
    <>
      {(loadError || isUsingOfflineData) && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[300] bg-surface border border-orange-400/30 text-textPrimary rounded-xl px-4 py-3 shadow-xl flex items-center gap-3 max-w-[92vw]">
          <WifiOff className="text-orange-400" size={18} />
          <span className="text-sm font-bold">{loadError || 'أنت تعمل الآن على بيانات محفوظة مؤقتا.'}</span>
          <button onClick={() => void refreshData()} className="text-primary text-sm font-black">إعادة المحاولة</button>
        </div>
      )}
      {shouldShowOfflineWriteNotice && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[290] bg-[#1f2937] text-white border border-orange-400/40 rounded-xl px-4 py-2 shadow-xl flex items-center gap-2.5 max-w-[94vw]">
          <WifiOff className="text-orange-300 shrink-0" size={16} />
          <div className="text-xs font-bold leading-snug">
            {!syncStatus.online
              ? 'أوفلاين — محفوظ محليًا لحين الاتصال.'
              : 'جاري مزامنة العمليات مع السيرفر...'}
            {hasPendingOfflineWrites && (
              <span className="mr-2 text-orange-200">
                (منتظرة: {syncStatus.pendingCount})
              </span>
            )}
          </div>
        </div>
      )}
      {children}
    </>
  );
};

/** Ordering from the QR menu is an extra the super admin switches on; without it the address opens the menu. */
const QrOrdering = () => {
  const { isOn, refresh } = useFeatures();
  const [checked, setChecked] = useState(false);
  // The phone may remember older settings: ask the server before turning the customer away.
  useEffect(() => { void refresh().finally(() => setChecked(true)); }, [refresh]);
  if (isOn('cap:qr.ordering')) return <FeaturePage pageId="qr"><CustomerOrderPage /></FeaturePage>;
  return checked ? <Navigate to="/qr" replace /> : null;
};

const ProtectedDataShell = () => (
  <DataProvider>
    <DataStatusGate>
      <AppShell />
    </DataStatusGate>
  </DataProvider>
);

const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
          <FeaturesProvider>
            <AppErrorBoundary>
            <Router>
              <Routes>
                <Route path="/super-admin/*" element={<Suspense fallback={null}><SuperAdminApp /></Suspense>} />

                <Route element={<StoreGate />}>
                  <Route path="/login" element={<Login />} />
                  <Route path="/qr" element={<Suspense fallback={null}><QrMenu /></Suspense>} />
                  <Route path="/qr/order" element={<QrOrdering />} />

                  <Route element={<ProtectedRoute />}>
                    <Route path="/" element={<ProtectedDataShell />}>
                      {PAGES.filter(page => SCREENS[page.id]).map(page => {
                        const Screen = SCREENS[page.id];
                        const element = <FeaturePage pageId={page.id}><Screen /></FeaturePage>;
                        return page.path === '/'
                          ? <Route key={page.id} index element={element} />
                          : <Route key={page.id} path={page.path.slice(1)} element={element} />;
                      })}
                      {EXTRA_ROUTES.map(({ path, pageId, Screen }) => (
                        <Route key={path} path={path} element={<FeaturePage pageId={pageId}><Screen /></FeaturePage>} />
                      ))}
                    </Route>
                  </Route>
                </Route>

                <Route path="*" element={<NotFound />} />
              </Routes>
            </Router>
            </AppErrorBoundary>
            <DocumentViewer />
            <ToastContainer />
            <ConfirmDialog />
          </FeaturesProvider>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
