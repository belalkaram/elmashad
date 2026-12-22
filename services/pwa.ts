// Installing the site as an app: platform detection, the install prompt and the service worker.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const INSTALL_CHANGED = 'terrea:install-changed';
let installEvent: InstallPromptEvent | null = null;

const ua = () => navigator.userAgent;
/** iPadOS introduces itself as a Mac, but a Mac has no touch screen. */
export const isIOS = () => /iPhone|iPad|iPod/.test(ua()) || (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1);
export const isAndroid = () => /Android/.test(ua());
export const isMobile = () => isIOS() || isAndroid();
export const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const canPromptInstall = () => installEvent !== null;
const isCustomerPage = () => location.hash.startsWith('#/qr');

export function deviceName(): string {
  const device = /iPhone/.test(ua()) ? 'iPhone' : isIOS() ? 'iPad' : isAndroid() ? 'Android' : /Windows/.test(ua()) ? 'Windows' : /Macintosh/.test(ua()) ? 'Mac' : 'جهاز';
  const browser = /Edg/.test(ua()) ? 'Edge' : /SamsungBrowser/.test(ua()) ? 'Samsung' : /Firefox|FxiOS/.test(ua()) ? 'Firefox' : /Chrome|CriOS/.test(ua()) ? 'Chrome' : 'Safari';
  return isInstalled() ? `${device} (التطبيق)` : `${device} (${browser})`;
}

/** Runs before React mounts: the browser may offer installation at any moment after load. */
export function setupInstall() {
  // A customer who scanned a table's QR must not be offered the staff app.
  if (isCustomerPage()) document.querySelector('link[rel="manifest"]')?.remove();
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); // offered from our own card instead
    if (isCustomerPage()) return;
    installEvent = event as InstallPromptEvent;
    window.dispatchEvent(new Event(INSTALL_CHANGED));
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    window.dispatchEvent(new Event(INSTALL_CHANGED));
  });
}

export async function promptInstall(): Promise<boolean> {
  const event = installEvent;
  if (!event) return false;
  installEvent = null; // the browser allows each prompt once
  await event.prompt();
  const { outcome } = await event.userChoice;
  window.dispatchEvent(new Event(INSTALL_CHANGED));
  return outcome === 'accepted';
}

/** The running service worker, or null if it does not become active in time. */
export async function activeWorker(timeoutMs = 4000): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}
