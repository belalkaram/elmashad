import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { setupInstall } from './services/pwa';

setupInstall();

if (typeof window !== 'undefined') {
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
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && (import.meta as any).env?.PROD) {
  // A tapped notification asks the open app to go to its page.
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'OPEN_URL' && String(event.data.hash).startsWith('#/')) window.location.hash = event.data.hash;
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            // Auto-activate updated service worker so stale chunk manifests are cleared.
            next.postMessage({ type: 'SKIP_WAITING' });
            window.dispatchEvent(new CustomEvent('cafe:sw-update', { detail: { registration: reg } }));
          }
        });
      });
    }).catch(() => {});
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
