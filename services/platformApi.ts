import type { FeatureChange, StoreConfig, StoreStatus } from '../core/modules.mjs';

export class PlatformError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly fields: Record<string, string> = {}) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/platform${path}`, {
      method,
      credentials: 'same-origin',
      headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new PlatformError('تعذر الاتصال بالسيرفر', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new PlatformError(data?.error ?? 'حدث خطأ غير متوقع', res.status, data?.code, data?.fields);
  return data as T;
}

export interface SuperAdmin { name: string; email: string }
export interface ConfigState { config: StoreConfig; version: number }
export interface Overview extends ConfigState {
  live: { playstation: number; billiard: number; openShifts: number; pendingQr: number };
  usage: Record<'orders' | 'menu_items' | 'customers' | 'suppliers' | 'inventory_items' | 'employees' | 'tables' | 'gaming_devices', number>;
  store: { nameAr: string; nameEn: string; branchNameAr: string; phone: string; ownerUsername: string };
}
export interface AdminRow { id: string; email: string; name: string; isActive: boolean; locked: boolean; lastLoginAt: string | null; createdAt: string }
export interface AuditRow { id: string; adminName: string; action: string; details: Record<string, any>; createdAt: string }

export const platformApi = {
  login: (email: string, password: string) => call<SuperAdmin>('POST', '/login', { email, password }),
  logout: () => call<void>('POST', '/logout'),
  me: () => call<SuperAdmin>('GET', '/me'),
  changePassword: (current: string, next: string) => call<void>('PUT', '/me/password', { current, next }),
  overview: () => call<Overview>('GET', '/overview'),
  saveFeatures: (version: number, changes: FeatureChange[], acceptCascades: boolean) =>
    call<ConfigState>('PUT', '/features', { version, changes, acceptCascades }),
  saveLayout: (version: number, layout: Pick<StoreConfig, 'groups' | 'pages'>) => call<ConfigState>('PUT', '/layout', { version, ...layout }),
  saveStatus: (version: number, d: { status: StoreStatus; statusMessage: string; trialEndsAt: string | null }) =>
    call<ConfigState>('PUT', '/status', { version, ...d }),
  saveStore: (d: Overview['store'] & { ownerPassword?: string }) => call<void>('PUT', '/store', d),
  admins: () => call<AdminRow[]>('GET', '/admins'),
  addAdmin: (d: { email: string; name: string; password: string }) => call<AdminRow>('POST', '/admins', d),
  setAdminActive: (id: string, isActive: boolean) => call<void>('PUT', `/admins/${id}`, { isActive }),
  audit: () => call<AuditRow[]>('GET', '/audit'),
  backup: () => call<object>('GET', '/backup'),
};
