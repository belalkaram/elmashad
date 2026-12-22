// Terrèa Offline App Shell Service Worker
// Caches static HTML/JS/CSS assets for offline reload. NEVER caches /api/ responses.

const CACHE_NAME = 'terrea-shell-v5';
const SHELL_URLS = ['./', './index.html', './manifest.json', './terrea-logo.jpg', './icons/icon-192.png', './icons/badge-96.png'];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(SHELL_URLS.map(url => cache.add(url)))
    ).catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// ── Push notifications ───────────────────────────────────
// Each message carries a one-off token; sending it back proves to the server that THIS device got the message.
function acknowledge(message, event) {
  if (!message.id || !message.token) return Promise.resolve();
  return fetch('/api/push/ack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: message.id, token: message.token, event }),
  }).catch(() => {});
}

self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { /* show the generic text below */ }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Terrèa', {
      body: message.body || 'عندك إشعار جديد',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: message.tag,
      renotify: Boolean(message.tag),
      lang: 'ar',
      dir: 'rtl',
      data: { id: message.id, token: message.token, url: message.url || '/' },
    }).then(() => acknowledge(message, 'received'), () => acknowledge(message, 'failed'))
  );
  // Open windows refresh their bell at once.
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(windows =>
    windows.forEach(w => w.postMessage({ type: 'NOTIFICATION_RECEIVED' }))));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = new URL(data.url || '/', self.location.origin);
  event.waitUntil(Promise.all([
    acknowledge(data, 'seen'),
    target.origin !== self.location.origin ? null : self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async windows => {
      // Skip a customer's ordering page that happens to be open in the same browser.
      const open = windows.find(w => !new URL(w.url).hash.startsWith('#/qr'));
      if (!open) return self.clients.openWindow(target.href);
      await open.focus();
      // The app routes by hash: a message moves it there without reloading an open order.
      open.postMessage({ type: 'OPEN_URL', hash: target.hash || '#/' });
    }),
  ]));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // NEVER cache API requests — live financial/inventory data must always hit network or IndexedDB queue.
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') {
    return;
  }

  // Navigation requests: network-first, fallback to cached index.html when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then(r => r || caches.match('./')))
    );
    return;
  }

  // JS/CSS chunks under /assets/: network-first so new deployments never serve mismatched stale chunks,
  // and never cache HTML 404/rewrite fallback responses as JS/CSS.
  if (url.pathname.startsWith('/assets/') || req.destination === 'script' || req.destination === 'style') {
    event.respondWith(
      fetch(req)
        .then(res => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res && res.ok && url.origin === self.location.origin && !ct.includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // Other static assets (fonts/icons/images): stale-while-revalidate.
  event.respondWith(
    caches.match(req).then(cached => {
      const networkFetch = fetch(req)
        .then(res => {
          if (res && res.ok && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
