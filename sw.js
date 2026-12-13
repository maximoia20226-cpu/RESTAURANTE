/* ============================================================
   Restaurant Pro V2 · Service Worker
   Estrategia: HTML network-first, estáticos stale-while-revalidate.
   Nunca cachea Supabase, Stripe ni peticiones que no sean GET.
   ============================================================ */
const VERSION = 'rp-v2-61';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

const SHELL = [
  './',
  './cliente',
  './index.html',
  './legal.html',
  './cliente.html',
  './manifest.json',
];

const ASSETS = [
  './public/css/style.css?v=11',
  './public/css/app.css?v=13',
  './public/css/cliente.css?v=10',
  './public/css/cliente-v2.css?v=12',
  './public/css/mobile.css?v=13',
  './public/js/config.js?v=11',
  './public/js/supabase-client.js?v=10',
  './public/js/store.js?v=28',
  './public/js/ui.js?v=11',
  './public/js/charts.js?v=10',
  './public/js/consent.js?v=1',
  './public/js/app.js?v=33',
  './public/js/notifications.js?v=6',
  './public/audio/restaurant-alert.mp3?v=1',
  './public/js/checkout.js?v=11',
  './public/js/cliente.js?v=25',
  './public/js/pages/dashboard.js?v=11',
  './public/js/pages/pos.js?v=10',
  './public/js/pages/tables.js?v=15',
  './public/js/pages/kitchen.js?v=17',
  './public/js/pages/calls.js?v=15',
  './public/js/pages/menu.js?v=12',
  './public/js/pages/reviews.js?v=11',
  './public/js/pages/inventory.js?v=10',
  './public/js/pages/purchases.js?v=10',
  './public/js/pages/reports.js?v=13',
  './public/js/pages/users.js?v=18',
  './public/js/pages/payments.js?v=1',
  './public/img/logo.svg',
  './public/img/burger.svg',
  './public/img/pizza.svg',
  './public/img/pasta.svg',
  './public/img/pollo.svg',
  './public/img/ensalada.svg',
  './public/img/tiramisu.svg',
  './public/img/refresco.svg',
  './public/img/cerveza.svg',
  './public/img/hero-steak.svg',
  './public/img/chef-mascot.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(async (url) => {
      try {
        const res = await fetch(url);
        if (res.ok && !res.redirected) await shell.put(url, res);
      } catch { /* sin conexión */ }
    }));
    const assets = await caches.open(ASSET_CACHE);
    await Promise.all(ASSETS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res.ok && !res.redirected) await assets.put(url, res);
      } catch { /* sin conexión */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      payload = event.data?.json() || {};
    } catch (error) {
      console.warn('Aviso push con formato inválido', error);
    }

    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some((client) => {
      if (client.visibilityState !== 'visible') return false;
      const path = new URL(client.url).pathname;
      return path === '/' || path.endsWith('/index.html');
    })) return;

    await self.registration.showNotification(payload.title || 'Restaurant Pro', {
      body: payload.body || 'Hay una novedad en el restaurante.',
      icon: '/public/img/logo.svg',
      badge: '/public/img/logo.svg',
      vibrate: [250, 100, 250, 100, 450],
      tag: payload.tag || 'restaurant-pro-alert',
      renotify: true,
      data: { url: payload.url || '/index.html#calls' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const requestedUrl = new URL(event.notification.data?.url || '/index.html', self.location.origin);
    const targetUrl = requestedUrl.origin === self.location.origin
      ? requestedUrl.href
      : new URL('/index.html', self.location.origin).href;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (typeof client.focus !== 'function') continue;
      if (typeof client.navigate === 'function') await client.navigate(targetUrl);
      return client.focus();
    }
    return self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/functions/v1/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh.ok && !fresh.redirected) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(request, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        const cached = await caches.match(request);
        if (cached) return cached;
        const isClient = /^\/(menu|carta)\//.test(url.pathname);
        const shell = isClient
          ? (await caches.match('./cliente')) || (await caches.match('./cliente.html'))
          : (await caches.match('./')) || (await caches.match('./index.html'));
        return shell || new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    const network = fetch(request).then(async (response) => {
      if (response && response.ok) {
        const cache = await caches.open(ASSET_CACHE);
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    }).catch(() => null);
    return cached || (await network) || new Response('', { status: 504 });
  })());
});
