import { createRoot } from 'react-dom/client';
import { createElement } from 'react';
import { setupInstall } from './services/pwa';

setupInstall(); // first: the browser may offer installation before the app has loaded

window.addEventListener('vite:preloadError', event => {
  event.preventDefault();
  if (!navigator.onLine) return;
  try {
    const last = Number(sessionStorage.getItem('terrea_chunk_reload') || 0);
    if (Date.now() - last > 15000) {
      sessionStorage.setItem('terrea_chunk_reload', String(Date.now()));
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}
const root = createRoot(rootElement);

// Customers who scan the QR code get the menu alone; the app (about ten times bigger) never loads on their phones.
const isMenu = () => /^#\/qr(\?|$)/.test(window.location.hash);

if (isMenu()) {
  window.addEventListener('hashchange', () => { if (!isMenu()) window.location.reload(); });
  void import('./pages/QrMenu').then(m => root.render(createElement(m.default)));
} else {
  void import('./main').then(m => m.mountApp(root));
}
