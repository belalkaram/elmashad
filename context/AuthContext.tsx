import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { UserRole, Employee } from '../types';
import { api, ApiError } from '../services/api';
import { processSyncQueue } from '../services/syncService';
import { keepPushAlive } from '../services/push';
import { notify } from '../store/toastStore';
import { compileRole, type PermissionSet } from '../core/permissions.mjs';

interface AuthContextType {
  isAuthenticated: boolean;
  userRole: UserRole | null;
  roleNameAr: string | null;
  roleNameEn: string | null;
  homePath: string;
  permissions: PermissionSet;
  hideCosts: boolean;
  ownShiftOnly: boolean;
  userId: string | null;
  login: (u: string, p: string) => Promise<boolean>;
  logout: () => void;
  user: string | null;
  currentEmployee: Employee | null;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const EMPTY_PERMS: PermissionSet = { superuser: false, grants: {}, fields: {} };

const getInitialAuthState = () => {
  try {
    const savedAuth = localStorage.getItem('isAuthenticated');
    const savedRole = localStorage.getItem('userRole') as UserRole;
    const savedUserName = localStorage.getItem('userName');
    const savedEmp = localStorage.getItem('currentEmployee');
    const savedPerms = localStorage.getItem('userPermissions');
    if (savedAuth === 'true' && savedRole) {
      const permissions: PermissionSet = savedPerms ? JSON.parse(savedPerms) : compileRole(savedRole);
      return {
        isAuthenticated: true,
        userId: localStorage.getItem('userId') || null,
        user: savedUserName || 'المستخدم',
        userRole: savedRole,
        roleNameAr: localStorage.getItem('roleNameAr') || null,
        roleNameEn: localStorage.getItem('roleNameEn') || null,
        homePath: localStorage.getItem('roleHomePath') || '/',
        permissions,
        hideCosts: localStorage.getItem('hideCosts') === 'true',
        ownShiftOnly: localStorage.getItem('ownShiftOnly') === 'true',
        currentEmployee: savedEmp ? JSON.parse(savedEmp) : null,
        isLoading: true,
      };
    }
  } catch (err) {
    console.error('Error reading auth state:', err);
  }
  return {
    isAuthenticated: false,
    userId: null,
    user: null,
    userRole: null,
    roleNameAr: null,
    roleNameEn: null,
    homePath: '/',
    permissions: EMPTY_PERMS,
    hideCosts: false,
    ownShiftOnly: false,
    currentEmployee: null,
    isLoading: true,
  };
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const initialState = getInitialAuthState();
  const [isAuthenticated, setIsAuthenticated] = useState(initialState.isAuthenticated);
  const [userId, setUserId] = useState<string | null>(initialState.userId);
  const [userRole, setUserRole] = useState<UserRole | null>(initialState.userRole);
  const [roleNameAr, setRoleNameAr] = useState<string | null>(initialState.roleNameAr);
  const [roleNameEn, setRoleNameEn] = useState<string | null>(initialState.roleNameEn);
  const [homePath, setHomePath] = useState<string>(initialState.homePath);
  const [permissions, setPermissions] = useState<PermissionSet>(initialState.permissions);
  const [hideCosts, setHideCosts] = useState<boolean>(initialState.hideCosts);
  const [ownShiftOnly, setOwnShiftOnly] = useState<boolean>(initialState.ownShiftOnly);
  const [user, setUser] = useState<string | null>(initialState.user);
  const [currentEmployee, setCurrentEmployee] = useState<Employee | null>(initialState.currentEmployee);
  const [isLoading, setIsLoading] = useState(initialState.isLoading);

  const applyAuthUser = (u: any) => {
    const perms: PermissionSet = u.permissions || compileRole(u.role);
    const empObj = u.employeeId
      ? ({ id: u.employeeId, nameAr: u.name, nameEn: u.name, role: u.role, username: u.username } as Employee)
      : null;
    setIsAuthenticated(true);
    setUserId(u.id);
    setUserRole(u.role);
    setRoleNameAr(u.roleNameAr || null);
    setRoleNameEn(u.roleNameEn || null);
    setHomePath(u.homePath || '/');
    setPermissions(perms);
    setHideCosts(Boolean(u.hideCosts));
    setOwnShiftOnly(Boolean(u.ownShiftOnly));
    setUser(u.name);
    setCurrentEmployee(empObj);

    localStorage.setItem('isAuthenticated', 'true');
    localStorage.setItem('userId', u.id);
    localStorage.setItem('userRole', u.role);
    localStorage.setItem('userName', u.name);
    if (u.roleNameAr) localStorage.setItem('roleNameAr', u.roleNameAr); else localStorage.removeItem('roleNameAr');
    if (u.roleNameEn) localStorage.setItem('roleNameEn', u.roleNameEn); else localStorage.removeItem('roleNameEn');
    localStorage.setItem('roleHomePath', u.homePath || '/');
    localStorage.setItem('userPermissions', JSON.stringify(perms));
    localStorage.setItem('hideCosts', String(Boolean(u.hideCosts)));
    localStorage.setItem('ownShiftOnly', String(Boolean(u.ownShiftOnly)));
    if (empObj) localStorage.setItem('currentEmployee', JSON.stringify(empObj));
    else localStorage.removeItem('currentEmployee');
  };

  const clearLocalAuth = () => {
    setIsAuthenticated(false);
    setUserId(null);
    setUserRole(null);
    setRoleNameAr(null);
    setRoleNameEn(null);
    setHomePath('/');
    setPermissions(EMPTY_PERMS);
    setHideCosts(false);
    setOwnShiftOnly(false);
    setUser(null);
    setCurrentEmployee(null);
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('userId');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userName');
    localStorage.removeItem('roleNameAr');
    localStorage.removeItem('roleNameEn');
    localStorage.removeItem('roleHomePath');
    localStorage.removeItem('userPermissions');
    localStorage.removeItem('hideCosts');
    localStorage.removeItem('ownShiftOnly');
    localStorage.removeItem('currentEmployee');
  };

  useEffect(() => {
    let active = true;
    const hash = window.location.hash || '';
    if (hash.startsWith('#/qr') || hash.startsWith('#/super-admin')) {
      setIsLoading(false);
      return;
    }

    (async () => {
      try {
        const res = await api.auth.me();
        if (!active) return;
        applyAuthUser(res.user);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          clearLocalAuth();
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    const onAuthRequired = () => {
      clearLocalAuth();
      if (!window.location.hash.startsWith('#/login') && !window.location.hash.startsWith('#/qr')) {
        window.location.hash = '#/login';
      }
    };
    window.addEventListener('cafe:auth-required', onAuthRequired);

    return () => {
      active = false;
      window.removeEventListener('cafe:auth-required', onAuthRequired);
    };
  }, []);

  const login = async (u: string, p: string): Promise<boolean> => {
    try {
      const res = await api.auth.login(u.trim().toLowerCase(), p);
      applyAuthUser(res.user);
      void processSyncQueue();
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return false;
      }
      throw err;
    }
  };

  // Keeps this device's notifications registered: on opening the app, after signing in, and on coming back to it.
  useEffect(() => {
    if (!isAuthenticated || !userId || isLoading) return;
    let lastRun = 0;
    let warned = false;
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRun < 10 * 60_000) return;
      lastRun = Date.now();
      if (!(await keepPushAlive(userId)) && !warned) {
        warned = true;
        notify.error('الإشعارات وقفت على الجهاز ده. افتح الإعدادات ← الإشعارات عشان ترجّعها.');
      }
    };
    void check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [isAuthenticated, userId, isLoading]);

  const logout = () => {
    void api.auth.logout().catch(() => {});
    clearLocalAuth();
  };

  return (
    <AuthContext.Provider value={{
      isAuthenticated,
      userRole,
      roleNameAr,
      roleNameEn,
      homePath,
      permissions,
      hideCosts,
      ownShiftOnly,
      userId,
      login,
      logout,
      user,
      currentEmployee,
      isLoading,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
