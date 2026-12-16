import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { UserRole, Employee } from '../types';
import { api, ApiError } from '../services/api';
import { processSyncQueue } from '../services/syncService';

interface AuthContextType {
  isAuthenticated: boolean;
  userRole: UserRole | null;
  userId: string | null;
  login: (u: string, p: string) => Promise<boolean>;
  logout: () => void;
  user: string | null;
  currentEmployee: Employee | null;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const getInitialAuthState = () => {
  try {
    const savedAuth = localStorage.getItem('isAuthenticated');
    const savedRole = localStorage.getItem('userRole') as UserRole;
    const savedUserName = localStorage.getItem('userName');
    const savedEmp = localStorage.getItem('currentEmployee');
    if (savedAuth === 'true' && savedRole) {
      return {
        isAuthenticated: true,
        userId: localStorage.getItem('userId') || null,
        user: savedUserName || 'المستخدم',
        userRole: savedRole,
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
    currentEmployee: null,
    isLoading: true,
  };
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const initialState = getInitialAuthState();
  const [isAuthenticated, setIsAuthenticated] = useState(initialState.isAuthenticated);
  const [userId, setUserId] = useState<string | null>(initialState.userId);
  const [userRole, setUserRole] = useState<UserRole | null>(initialState.userRole);
  const [user, setUser] = useState<string | null>(initialState.user);
  const [currentEmployee, setCurrentEmployee] = useState<Employee | null>(initialState.currentEmployee);
  const [isLoading, setIsLoading] = useState(initialState.isLoading);

  const clearLocalAuth = () => {
    setIsAuthenticated(false);
    setUserId(null);
    setUserRole(null);
    setUser(null);
    setCurrentEmployee(null);
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('userId');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userName');
    localStorage.removeItem('currentEmployee');
  };

  useEffect(() => {
    let active = true;
    const hash = window.location.hash || '';
    // Public QR and super-admin routes do not need cafe session check on mount
    if (hash.startsWith('#/qr') || hash.startsWith('#/super-admin')) {
      setIsLoading(false);
      return;
    }

    (async () => {
      try {
        const res = await api.auth.me();
        if (!active) return;
        const u = res.user;
        const empObj = u.employeeId
          ? ({ id: u.employeeId, nameAr: u.name, nameEn: u.name, role: u.role, username: u.username } as Employee)
          : null;
        setIsAuthenticated(true);
        setUserId(u.id);
        setUserRole(u.role);
        setUser(u.name);
        setCurrentEmployee(empObj);
        localStorage.setItem('isAuthenticated', 'true');
        localStorage.setItem('userId', u.id);
        localStorage.setItem('userRole', u.role);
        localStorage.setItem('userName', u.name);
        if (empObj) localStorage.setItem('currentEmployee', JSON.stringify(empObj));
        else localStorage.removeItem('currentEmployee');
      } catch (err) {
        if (!active) return;
        // H10: keep cached session when offline/network error; only clear on 401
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
      const authUser = res.user;
      const empObj = authUser.employeeId
        ? ({ id: authUser.employeeId, nameAr: authUser.name, nameEn: authUser.name, role: authUser.role, username: authUser.username } as Employee)
        : null;
      setIsAuthenticated(true);
      setUserId(authUser.id);
      setUserRole(authUser.role);
      setUser(authUser.name);
      setCurrentEmployee(empObj);
      localStorage.setItem('isAuthenticated', 'true');
      localStorage.setItem('userId', authUser.id);
      localStorage.setItem('userRole', authUser.role);
      localStorage.setItem('userName', authUser.name);
      if (empObj) localStorage.setItem('currentEmployee', JSON.stringify(empObj));
      else localStorage.removeItem('currentEmployee');
      void processSyncQueue();
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return false;
      }
      throw err;
    }
  };

  const logout = () => {
    void api.auth.logout().catch(() => {});
    clearLocalAuth();
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated, userRole, userId, login, logout, user, currentEmployee, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
