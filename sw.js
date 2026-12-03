/* ============================================================
   Restaurant Pro V2 · Service Worker
   Estrategia: HTML network-first, estáticos stale-while-revalidate.
   Nunca cachea Supabase, Stripe ni peticiones que no sean GET.
   ============================================================ */
const VERSION = 'rp-v2-7';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

const SHELL = [
  './',
  './cliente',
  './index.html',
  './cliente.html',
  './manifest.json',
];

const ASSETS = [
  './public/css/style.css',
  './public/css/app.css',
  './public/css/cliente.css',
  './public/css/cliente-v2.css',
  './public/css/mobile.css',
  './public/js/config.js',
  './public/js/supabase-client.js',
  './public/js/store.js',
  './public/js/ui.js',
  './public/js/charts.js',
  './public/js/app.js',
  './public/js/checkout.js',
  './public/js/cliente.js',
  './public/js/pages/dashboard.js',
  './public/js/pages/pos.js',
  './public/js/pages/tables.js',
  './public/js/pages/kitchen.js',
  './public/js/pages/calls.js',
  './public/js/pages/menu.js',
  './public/js/pages/reviews.js',
  './public/js/pages/inventory.js',
  './public/js/pages/purchases.js',
  './public/js/pages/reports.js',
  './public/js/pages/users.js',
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
    await Promise.all(ASSETS.map((url) => assets.add(url).catch(() => {})));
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
