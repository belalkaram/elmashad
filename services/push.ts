// This device's side of Web Push: permission, browser subscription, and keeping the server's copy in step.
import { api, type PushStatus } from './api';
import { activeWorker, deviceName, isIOS, isInstalled } from './pwa';

/** The user who switched notifications on here; another account on the same device has to opt in itself. */
const OWNER_KEY = 'terrea_push_owner';
const owner = () => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const decodeKey = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a) return false;
  const bytes = new Uint8Array(a);
  return bytes.length === b.length && bytes.every((v, i) => v === b[i]);
}

export interface DeviceState {
  supported: boolean;
  needsInstall: boolean;
  installed: boolean;
  permission: NotificationPermission;
  worker: boolean;
  /** Registered on the server with exactly the subscription this browser holds. */
  subscribed: boolean;
  server: PushStatus;
}

export async function inspectDevice(userId: string | null): Promise<DeviceState> {
  const supported = pushSupported();
  const registration = supported ? await activeWorker() : null;
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  const server = await api.push.status(subscription?.endpoint);
  const keyMatches = Boolean(subscription && server.publicKey && sameKey(subscription.options.applicationServerKey, decodeKey(server.publicKey)));
  return {
    supported,
    installed: isInstalled(),
    // iPhone and iPad only expose notifications to apps opened from the home screen.
    needsInstall: isIOS() && !isInstalled(),
    permission: 'Notification' in window ? Notification.permission : 'default',
    worker: Boolean(registration),
    subscribed: Boolean(server.device && keyMatches && owner() === userId),
    server,
  };
}

async function subscribeAndSave(userId: string, publicKey: string) {
  const registration = await activeWorker(10000);
  if (!registration) throw new Error('خدمة التطبيق في الخلفية مش شغالة. اقفل التطبيق وافتحه تاني.');
  const key = decodeKey(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  await api.push.subscribe({ endpoint, keys, deviceName: deviceName() });
  localStorage.setItem(OWNER_KEY, userId);
}

/** Must be called straight from a tap: browsers refuse a permission request that comes later. */
export async function enablePush(userId: string, publicKey: string): Promise<NotificationPermission> {
  const permission = await Notification.requestPermission();
  if (permission === 'granted') await subscribeAndSave(userId, publicKey);
  return permission;
}

export async function repairWorker() {
  await navigator.serviceWorker.register('/sw.js');
  await activeWorker(10000);
}

export async function disablePush(deviceId?: string) {
  localStorage.removeItem(OWNER_KEY);
  const registration = await activeWorker();
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
  if (deviceId) await api.push.removeDevice(deviceId);
}

/**
 * Runs whenever the app opens: a browser can drop or replace its subscription, and a new sign-in starts a new
 * session. Returns false when notifications were on for this user and could not be restored.
 */
export async function keepPushAlive(userId: string): Promise<boolean> {
  if (owner() !== userId || !pushSupported() || !navigator.onLine) return true;
  if (Notification.permission !== 'granted') return false;
  try {
    const { publicKey } = await api.push.status();
    if (!publicKey) return false;
    await subscribeAndSave(userId, publicKey);
    return true;
  } catch (err) {
    return Boolean((err as { isNetworkError?: boolean }).isNetworkError);
  }
}
