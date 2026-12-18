import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import {
  buildNav, canOpenPage, DEFAULT_CONFIG, effectiveFeatures, storeState,
  type NavGroup, type StoreConfig, type StoreState,
} from '../core/modules.mjs';

// Last known configuration, so the cafe opens with the right sections while offline.
const CACHE_KEY = 'elmashad-features';
const REFRESH_MS = 30000;

export type NavRole = 'admin' | 'cashier';

interface FeaturesContextType {
  config: StoreConfig;
  store: StoreState;
  ready: boolean;
  /** 'page:pos' | 'cap:pos.credit' | 'module:qr' */
  isOn: (key: string) => boolean;
  canOpen: (pageId: string, role: NavRole) => boolean;
  nav: (role: NavRole) => NavGroup[];
  refresh: () => Promise<void>;
}

const FeaturesContext = createContext<FeaturesContextType | undefined>(undefined);

const readCache = (): StoreConfig | null => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? { ...DEFAULT_CONFIG, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
};

export const FeaturesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<StoreConfig | null>(readCache);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    try {
      const { config: fresh } = await api.features.get();
      const json = JSON.stringify(fresh);
      localStorage.setItem(CACHE_KEY, json);
      // Keep the same object when nothing changed, so open screens do not re-render.
      setConfig(prev => (prev && JSON.stringify(prev) === json ? prev : fresh));
    } catch {
      setConfig(prev => prev ?? { ...DEFAULT_CONFIG });
    } finally {
      setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(onVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [refresh]);

  const value = useMemo<FeaturesContextType>(() => {
    const current = config ?? DEFAULT_CONFIG;
    const features = effectiveFeatures(current);
    return {
      config: current,
      store: storeState(current, now),
      ready: config !== null,
      isOn: key => features.has(key),
      canOpen: (pageId, role) => canOpenPage(current, features, pageId, role),
      nav: role => buildNav(current, role),
      refresh,
    };
  }, [config, now, refresh]);

  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>;
};

export const useFeatures = () => {
  const context = useContext(FeaturesContext);
  if (!context) throw new Error('useFeatures must be used within FeaturesProvider');
  return context;
};
