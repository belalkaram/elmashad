
import React from 'react';
import { HashRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { LanguageProvider } from './context/LanguageContext';
import { DataProvider } from './context/DataContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastContainer } from './components/ui/ToastContainer';
import Layout from './components/Layout';
import { UserRole } from './types';

import Login from './pages/Login';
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
import UserManagement from './pages/Settings/UserManagement';
import Shifts from './pages/Shifts';
import Reports from './pages/Reports';
import PlayStation from './pages/Gaming/PlayStation';
import Billiard from './pages/Gaming/Billiard';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
}

const ProtectedRoute = ({ allowedRoles }: ProtectedRouteProps) => {
  const { isAuthenticated, userRole } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (allowedRoles && userRole && !allowedRoles.includes(userRole)) {
    if (userRole === 'cashier') return <Navigate to="/pos" replace />;
    if (userRole === 'manager') return <Navigate to="/inventory" replace />;
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
};

const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
          <DataProvider>
            <Router>
              <Routes>
                <Route path="/login" element={<Login />} />

                <Route element={<ProtectedRoute />}>
                  <Route path="/" element={<Layout />}>

                    {/* Dashboard */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'accountant']} />}>
                      <Route index element={<Dashboard />} />
                    </Route>

                    {/* POS */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'cashier']} />}>
                      <Route path="pos" element={<POS />} />
                      <Route path="pos/shifts" element={<Shifts />} />
                      <Route path="pos/reports" element={<Reports />} />
                    </Route>

                    {/* Menu & Categories */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'accountant', 'manager']} />}>
                      <Route path="menu" element={<Menu />} />
                      <Route path="categories" element={<Categories />} />
                    </Route>

                    {/* Customers & Suppliers */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'accountant', 'cashier']} />}>
                      <Route path="customers" element={<Customers />} />
                      <Route path="suppliers" element={<Suppliers />} />
                    </Route>

                    {/* Sales Invoices only */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'accountant', 'cashier']} />}>
                      <Route path="invoices/sales" element={<Sales />} />
                      <Route path="invoices" element={<Sales />} />
                      <Route path="sales" element={<Sales />} />
                    </Route>

                    {/* Inventory */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'accountant', 'manager', 'chef']} />}>
                      <Route path="inventory" element={<Inventory />} />
                      <Route path="inventory/movement" element={<StockMovement />} />
                      <Route path="inventory/shortage" element={<StockShortage />} />
                    </Route>

                    {/* Gaming */}
                    <Route element={<ProtectedRoute allowedRoles={['admin', 'cashier']} />}>
                      <Route path="gaming/playstation" element={<PlayStation />} />
                      <Route path="gaming/billiard" element={<Billiard />} />
                    </Route>

                    {/* Settings */}
                    <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
                      <Route path="settings" element={<Settings />} />
                      <Route path="settings/system" element={<SystemSettings />} />
                      <Route path="settings/users" element={<UserManagement />} />
                    </Route>

                  </Route>
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Router>
            <ToastContainer />
          </DataProvider>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
