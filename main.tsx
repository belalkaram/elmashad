import React from 'react';
import type { Root } from 'react-dom/client';
import './index.css';
import App from './App';

/** The full app: everything except the customer's QR menu. */
export function mountApp(root: Root) {
  // Customers ordering by QR do not get the service worker: it would download the whole staff app to their phones.
  if ('serviceWorker' in navigator && (import.meta as any).env?.PROD && !window.location.hash.startsWith('#/qr')) {
    // A tapped notification asks the open app to go to its page.
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'OPEN_URL' && String(event.data.hash).startsWith('#/')) window.location.hash = event.data.hash;
    });
    const register = () => {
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
    };
    // This file loads on demand, so the page may have finished loading already.
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register);
  }

  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
