import { CONFIG, useDemoMode, setDemoMode } from './config.js';
import { store } from './store.js';
import { playNotificationSound, shouldPlayStaffNotification, vibrateNotification } from './notifications.js?v=6';
import {
  $, $$, escapeHtml, money, formatDate, timeAgo, initials, roleLabel,
  toast, modal, confirmDialog, loading, debounce, statusLabel, statusClass,
} from './ui.js';

import dashboardPage from './pages/dashboard.js';
import posPage from './pages/pos.js';
import tablesPage from './pages/tables.js?v=16';
import kitchenPage from './pages/kitchen.js?v=18';
import callsPage from './pages/calls.js?v=16';
import menuPage from './pages/menu.js';
import reviewsPage from './pages/reviews.js';
import inventoryPage from './pages/inventory.js';
import purchasesPage from './pages/purchases.js';
import reportsPage from './pages/reports.js';
import usersPage from './pages/users.js?v=19';
import paymentsPage from './pages/payments.js?v=1';

const routes = {
  dashboard: { page: dashboardPage, title: 'Dashboard', roles: ['owner', 'admin'], live: true },
  pos: { page: posPage, title: 'Punto de venta', roles: ['owner', 'admin', 'cashier'], live: false },
  tables: { page: tablesPage, title: 'Mesas', roles: ['owner', 'admin', 'waiter', 'cashier'], live: true },
  kitchen: { page: kitchenPage, title: 'Cocina', roles: ['owner', 'admin', 'kitchen'], live: true },
  calls: { page: callsPage, title: 'Llamados', roles: ['owner', 'admin', 'waiter'], live: true },
  menu: { page: menuPage, title: 'Carta / Menú', roles: ['owner', 'admin'], live: false },
  reviews: { page: reviewsPage, title: 'Reseñas', roles: ['owner', 'admin'], live: true },
  inventory: { page: inventoryPage, title: 'Inventario', roles: ['owner', 'admin'], live: false },
  purchases: { page: purchasesPage, title: 'Compras', roles: ['owner', 'admin'], live: false },
  reports: { page: reportsPage, title: 'Reportes', roles: ['owner', 'admin'], live: false },
  payments: { page: paymentsPage, title: 'Pagos por verificar', roles: ['owner', 'admin'], live: true },
  users: { page: usersPage, title: 'Usuarios y ajustes', roles: ['owner', 'admin'], live: false },
};

let currentPage = null;
let currentCleanup = null;
let booted = false;
let lastRenderedAt = 0;
let badgeTimer = null;

const ctx = {
  store,
  navigate,
  consumePushTarget,
  refresh: () => renderRoute(currentPage, true),
  can: (...roles) => roles.includes(store.getRole()) || store.getRole() === 'owner',
  isPlatformAdmin: () => store.isPlatformAdmin(),
  canManageLocales: () => store.canManageLocales(),
  isDemo: () => store.isDemo(),
  refreshBadges: updateBadges,
};

/* ============================================================
   LOGIN / SHELL
   ============================================================ */
function showLogin() {
  $('#loginScreen').hidden = false;
  $('#appShell').hidden = true;
  $('#loginPassword').value = '';
  const demo = store.isDemo();
  const demoBtn = $('#demoLoginBtn');
  if (demoBtn) demoBtn.hidden = !CONFIG.allowDemoMode;
  $('#loginSubtitle').textContent = demo
    ? 'Modo demostración · datos locales (no producción)'
    : 'Inicia sesión con tu cuenta de Supabase';
  const info = $('#loginInfo');
  info.hidden = !demo;
  info.textContent = demo
    ? 'Modo demo local sin backend. No usar con datos reales. En producción allowDemoMode=false.'
    : 'Usa el correo y contraseña creados en Supabase Authentication.';
}

function showApp() {
  $('#loginScreen').hidden = true;
  $('#appShell').hidden = false;
  renderUser();
  renderRestaurantSwitcher();
  renderTopbarClock();
  renderTopbarRate();
  syncUsdRate();
  renderRoleNavigation();
  const hashPage = (location.hash || '').replace('#', '') || defaultPage();
  navigate(hashPage);
  updateBadges();
}

/* Reloj y tasa del dólar junto al nombre del local. */
let topbarClockTimer = null;
function renderTopbarClock() {
  const el = $('#topClock');
  if (!el) return;
  const tick = () => { el.textContent = new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
  tick();
  if (topbarClockTimer) clearInterval(topbarClockTimer);
  topbarClockTimer = setInterval(tick, 1000);
}

function renderTopbarRate() {
  const el = $('#topRate');
  if (!el) return;
  const rate = store.getUsdRate();
  el.textContent = rate > 0 ? `$1 = Bs. ${rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';
  el.title = rate > 0 ? 'Tasa del dólar del local (se actualiza al entrar un administrador)' : 'Sin tasa configurada';
}

async function fetchUsdRate() {
  const sources = [
    // API con CORS abierto (verificado desde el dominio de la app).
    async () => {
      const r = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json');
      const j = await r.json();
      return Number(j.usd?.ves);
    },
    // Respaldo: tasa oficial de Venezuela (funciona en redes que permiten CORS).
    async () => {
      const r = await fetch('https://ve.dolarapi.com/v1/dolares/oficial');
      const j = await r.json();
      return Number(j.promedio || j.precio);
    },
  ];
  for (const src of sources) {
    try { const v = await src(); if (Number.isFinite(v) && v > 0) return v; } catch { /* siguiente fuente */ }
  }
  return 0;
}

async function syncUsdRate() {
  // Solo quien administra el local actualiza la tasa; el resto la lee.
  if (store.isDemo() || !store.canManageLocales()) return;
  try {
    const rate = await fetchUsdRate();
    if (!rate || Math.abs(rate - store.getUsdRate()) < 0.01) return;
    await store.updateUsdRate(rate);
  } catch { /* sin conexión a la API: se conserva la tasa guardada */ }
}

function defaultPage() {
  const role = store.getRole();
  if (role === 'kitchen') return 'kitchen';
  if (role === 'waiter') return 'tables';
  if (role === 'cashier') return 'pos';
  return 'dashboard';
}

function renderUser() {
  const profile = store.getProfile() || {};
  const name = profile.fullName || profile.full_name || profile.email?.split('@')[0] || 'Usuario';
  $('#userName').textContent = name;
  $('#userAvatar').textContent = initials(name);
  const hour = new Date().getHours();
  $('#userGreeting').textContent = hour < 12 ? 'Buenos días,' : hour < 19 ? 'Buenas tardes,' : 'Buenas noches,';
  document.title = `${routes[currentPage]?.title || 'Panel'} · Restaurant Pro`;
}

function renderRestaurantSwitcher() {
  const el = $('#restaurantSwitcher');
  const restaurants = store.getRestaurants();
  const current = store.getRestaurant();
  if (!current) { el.innerHTML = ''; return; }

  if (!store.canManageLocales()) {
    el.innerHTML = `<div class="restaurant-current" title="${escapeHtml(current.name)}">${escapeHtml(current.name)}${store.isDemo() ? ' · demo' : ''}</div>`;
    return;
  }

  const list = restaurants.length ? restaurants : [current];
  if (list.length < 2) {
    el.innerHTML = `<div class="restaurant-current" title="${escapeHtml(current.name)}">${escapeHtml(current.name)}${store.isDemo() ? ' · demo' : ''}</div>`;
    return;
  }
  el.innerHTML = `<select id="restaurantSelect" aria-label="Seleccionar local">
    ${list.map((r) => `<option value="${escapeHtml(r.id)}" ${r.id === current?.id ? 'selected' : ''}>${escapeHtml(r.name)}${store.isDemo() ? ' · demo' : ''}</option>`).join('')}
  </select>`;
  $('#restaurantSelect').addEventListener('change', async (e) => {
    try {
      loading(true);
      await store.switchRestaurant(e.target.value);
      toast('Local cambiado', 'success');
      renderRestaurantSwitcher();
      renderUser();
      renderRoleNavigation();
      navigate(defaultPage());
      updateBadges();
    } catch (err) {
      toast(err.message, 'error');
    } finally { loading(false); }
  });
}

/* ============================================================
   ROUTER
   ============================================================ */
function setActiveNav(page) {
  $$('.nav-item[data-page]').forEach((el) => el.classList.toggle('active', el.dataset.page === page));
}

function canAccess(page) {
  const route = routes[page];
  if (!route) return false;
  const role = store.getRole();
  return route.roles.includes(role) || role === 'owner';
}

function consumePushTarget(eventTypes) {
  const url = new URL(location.href);
  const eventType = url.searchParams.get('push');
  const recordId = url.searchParams.get('record');
  if (!eventTypes.includes(eventType) || !recordId) return null;
  url.searchParams.delete('push');
  url.searchParams.delete('record');
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  return { eventType, recordId };
}

function renderRoleNavigation() {
  $$('.nav-item[data-page]').forEach((el) => {
    el.hidden = !canAccess(el.dataset.page);
  });
  $$('.nav-item[data-roles]:not([data-page])').forEach((el) => {
    const roles = el.dataset.roles.split(',');
    el.hidden = !roles.includes(store.getRole()) && store.getRole() !== 'owner';
  });
  $$('.nav-section-label').forEach((label) => {
    let item = label.nextElementSibling;
    let hasVisibleLink = false;
    while (item && !item.classList.contains('nav-section-label')) {
      if (item.matches('.nav-item') && !item.hidden) hasVisibleLink = true;
      item = item.nextElementSibling;
    }
    label.hidden = !hasVisibleLink;
  });
}

async function navigate(page, { replaceHash = false } = {}) {
  if (!store.isLoggedIn()) { showLogin(); return; }
  if (!routes[page] || !canAccess(page)) {
    const fallback = defaultPage();
    if (page !== fallback) return navigate(fallback, { replaceHash: true });
    return;
  }

  if (currentCleanup) { try { currentCleanup(); } catch { /* noop */ } currentCleanup = null; }
  currentPage = page;
  setActiveNav(page);
  if (location.hash !== `#${page}`) {
    if (replaceHash) history.replaceState(null, '', `#${page}`);
    else history.pushState(null, '', `#${page}`);
  }
  document.title = `${routes[page].title} · Restaurant Pro`;
  setSidebarOpen(false);

  const content = $('#pageContent');
  content.innerHTML = `<div class="page-loading"><div class="loader-spinner"></div></div>`;
  try {
    const cleanup = await routes[page].page.render(content, ctx);
    if (typeof cleanup === 'function') currentCleanup = cleanup;
    lastRenderedAt = Date.now();
  } catch (err) {
    console.error(err);
    content.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><h3>No se pudo cargar la página</h3><p>${escapeHtml(err.message || err)}</p><button class="btn btn-primary" id="retryPage">Reintentar</button></div>`;
    content.querySelector('#retryPage')?.addEventListener('click', () => location.reload());
  }
  updateBadges();
}

async function renderRoute(page, force = false) {
  if (!page) return;
  if (!force && !routes[page]?.live) return;
  if (Date.now() - lastRenderedAt < 350) return;
  await navigate(page, { replaceHash: true });
}

/* ============================================================
   BADGES / NOTIFICACIONES
   ============================================================ */
async function updateBadges() {
  if (!store.isLoggedIn()) return;
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(async () => {
    try {
      const [calls, orders, inventory] = await Promise.all([
        store.getWaiterCalls(),
        store.getOrders({ limit: 120 }),
        store.getInventory(),
      ]);
      const pendingCalls = calls.filter((c) => c.status === 'pending').length;
      const kitchen = orders.filter((o) => ['pending', 'preparing'].includes(o.kitchenStatus) || o.status === 'pending').length;
      const ready = orders.filter((o) => o.kitchenStatus === 'ready' || o.status === 'ready').length;
      const lowStock = inventory.filter((i) => i.status === 'low' || i.status === 'out').length;

      setBadge('#callsBadge', pendingCalls);
      setBadge('#kitchenBadge', kitchen + ready);
      $('#notifDot').hidden = !(pendingCalls || kitchen || lowStock);
      renderNotifPanel(calls, orders, inventory);
    } catch (err) {
      console.warn('No se pudieron actualizar los avisos', err);
    }
  }, 250);
}

function setBadge(selector, count) {
  const el = $(selector);
  if (!el) return;
  el.hidden = !count;
  el.textContent = count > 99 ? '99+' : String(count);
}

function renderNotifPanel(calls = [], orders = [], inventory = []) {
  const pendingCalls = calls.filter((c) => c.status === 'pending').slice(0, 5);
  const readyOrders = orders.filter((o) => o.kitchenStatus === 'ready' || o.status === 'ready').slice(0, 5);
  const lowStock = inventory.filter((i) => i.status === 'low' || i.status === 'out').slice(0, 5);
  const items = [
    ...pendingCalls.map((c) => ({
      icon: '🔔', title: `${c.table?.name || 'Mesa'} pide ${c.reason.toLowerCase()}`,
      text: timeAgo(c.createdAt), page: 'calls',
    })),
    ...readyOrders.map((o) => ({
      icon: '✅', title: `Pedido #${o.orderNumber} listo`,
      text: `${o.table?.name || 'Sin mesa'} · ${timeAgo(o.updatedAt)}`, page: 'kitchen',
    })),
    ...lowStock.map((i) => ({
      icon: '📦', title: `${i.name} con ${i.stock} ${i.unit}`,
      text: 'Bajo stock', page: 'inventory',
    })),
  ];
  $('#notifList').innerHTML = items.length ? items.map((n) => `
    <div class="notif-item" data-page="${n.page}">
      <div class="notif-item-icon">${n.icon}</div>
      <div><strong>${escapeHtml(n.title)}</strong><span>${escapeHtml(n.text)}</span></div>
    </div>`).join('') : `<div class="empty-state" style="padding:30px 16px"><div class="empty-icon">🔔</div><p>Sin notificaciones pendientes</p></div>`;

  $$('#notifList .notif-item').forEach((el) => el.addEventListener('click', () => {
    $('#notifPanel').hidden = true;
    navigate(el.dataset.page);
  }));
}

/* ============================================================
   GLOBAL SEARCH
   ============================================================ */
const search = debounce(async (query) => {
  if (!query || query.length < 2) return;
  try {
    const [orders, products, tables] = await Promise.all([
      store.getOrders({ limit: 80 }),
      store.getProducts(),
      store.getTables(),
    ]);
    const q = query.toLowerCase();
    const orderHits = orders.filter((o) => String(o.orderNumber).includes(q) || (o.customerName || '').toLowerCase().includes(q) || (o.table?.name || '').toLowerCase().includes(q)).slice(0, 6);
    const productHits = products.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6);
    const tableHits = tables.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 6);

    modal.open({
      title: `Resultados para “${query}”`,
      size: 'md',
      body: `
        ${orderHits.length ? `<h4 class="search-section">Pedidos</h4>${orderHits.map((o) => `
          <button class="search-result" data-type="order" data-id="${escapeHtml(o.id)}">
            <span>#${o.orderNumber} · ${escapeHtml(o.table?.name || 'Sin mesa')}</span>
            <small>${escapeHtml(o.customerName || 'Cliente')} · ${money(o.total, store.getRestaurant()?.currency)}</small>
          </button>`).join('')}` : ''}
        ${tableHits.length ? `<h4 class="search-section">Mesas</h4>${tableHits.map((t) => `
          <button class="search-result" data-type="table" data-id="${escapeHtml(t.id)}">
            <span>${escapeHtml(t.name)}</span><small>${statusLabel(t.status)}</small>
          </button>`).join('')}` : ''}
        ${productHits.length ? `<h4 class="search-section">Productos</h4>${productHits.map((p) => `
          <button class="search-result" data-type="product" data-id="${escapeHtml(p.id)}">
            <span>${escapeHtml(p.name)}</span><small>${money(p.price, store.getRestaurant()?.currency)}</small>
          </button>`).join('')}` : ''}
        ${!orderHits.length && !tableHits.length && !productHits.length ? '<p class="confirm-text">No se encontraron coincidencias.</p>' : ''}
      `,
    });
    $$('#appModal .search-result').forEach((el) => el.addEventListener('click', () => {
      modal.close();
      if (el.dataset.type === 'table') navigate('tables');
      else if (el.dataset.type === 'product') navigate('menu');
      else navigate('dashboard');
    }));
  } catch (err) { toast(err.message, 'error'); }
}, 350);

/* ============================================================
   SHELL EVENTS
   ============================================================ */
function setSidebarOpen(open) {
  const sidebar = $('#appSidebar');
  const backdrop = $('#sidebarBackdrop');
  if (sidebar) sidebar.classList.toggle('open', Boolean(open));
  if (backdrop) backdrop.hidden = !open;
  document.body.classList.toggle('sidebar-open', Boolean(open));
}

function bindShellEvents() {
  $('#logoutBtn').addEventListener('click', async () => {
    const ok = await confirmDialog('Cerrar sesión', '¿Quieres salir del panel?', 'Salir');
    if (!ok) return;
    try {
      await store.signOut();
      showLogin();
      toast('Sesión cerrada', 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  $('#mobileMenuBtn').addEventListener('click', () => {
    setSidebarOpen(!$('#appSidebar').classList.contains('open'));
  });
  $('#sidebarBackdrop')?.addEventListener('click', () => setSidebarOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setSidebarOpen(false);
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1024) setSidebarOpen(false);
  });

  $('#notifBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('#notifPanel').hidden = !$('#notifPanel').hidden;
  });
  $('#notifClose').addEventListener('click', () => { $('#notifPanel').hidden = true; });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#notifPanel') && !e.target.closest('#notifBtn')) $('#notifPanel').hidden = true;
  });

  $('#userMenuBtn').addEventListener('click', () => {
    const profile = store.getProfile() || {};
    const restaurant = store.getRestaurant() || {};
    modal.open({
      title: 'Tu cuenta',
      size: 'sm',
      body: `
        <div style="text-align:center;margin-bottom:16px">
          <div class="user-avatar" style="width:64px;height:64px;font-size:1.3rem;margin:0 auto 10px">${initials(profile.fullName || profile.email || '')}</div>
          <h3 style="color:#fff">${escapeHtml(profile.fullName || 'Usuario')}</h3>
          <p class="text-muted" style="font-size:.82rem">${escapeHtml(profile.email || '')}</p>
          <span class="badge badge-blue" style="margin-top:8px">${roleLabel(store.getRole())}</span>
          ${store.isPlatformAdmin() ? '<span class="badge badge-green" style="margin-top:8px">Superadministrador</span>' : ''}
        </div>
        <div class="settings-row"><span class="label">Local</span><span class="value">${escapeHtml(restaurant.name || '—')}</span></div>
        ${store.canManageLocales() ? `
          <div class="settings-row"><span class="label">Plan</span><span class="value">${escapeHtml((store.getSubscription()?.planId || restaurant.plan || 'pro').toUpperCase())}</span></div>
          <div class="settings-row"><span class="label">Modo</span><span class="value">${store.isDemo() ? 'Demostración' : 'Supabase'}</span></div>
        ` : ''}
      `,
      footer: `<button class="btn btn-secondary" data-modal-close>Volver</button>
               ${['owner','admin'].includes(store.getRole()) ? '<button class="btn btn-primary" id="goSettings">Ajustes</button>' : ''}`,
    });
    const go = $('#goSettings');
    if (go) go.addEventListener('click', () => { modal.close(); navigate('users'); });
  });

  $('#globalSearch').addEventListener('input', (e) => search(e.target.value.trim()));
  $('#globalSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(e.target.value.trim()); });

  window.addEventListener('hashchange', () => {
    const page = (location.hash || '').replace('#', '');
    if (page && page !== currentPage) navigate(page, { replaceHash: true });
  });

  store.onChange(({ event, detail }) => {
    if (event === 'login') { if (!booted) { booted = true; } showApp(); }
    if (event === 'logout') showLogin();
    if (event === 'restaurant') { renderRestaurantSwitcher(); renderTopbarRate(); }
    if (shouldPlayStaffNotification(event, detail, store.getRole())) {
      playNotificationSound();
      vibrateNotification();
    }
    if (['order', 'payment', 'call', 'realtime', 'review', 'restaurant'].includes(event)) {
      updateBadges();
      if (routes[currentPage]?.live) renderRoute(currentPage);
    }
  });

  // Respaldo si el tiempo real se cae: refresca la página en vivo cada 25 s.
  setInterval(() => {
    if (document.hidden || document.querySelector('[role=dialog]')) return;
    if (routes[currentPage]?.live) renderRoute(currentPage);
  }, 25000);

  // `PASSWORD_RECOVERY`: enlace de recuperación válido (expira en Supabase). Reenviar a página de cambio.
  if (store.sb?.auth) {
    store.sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && !location.pathname.endsWith('/reset-password.html')) {
        location.href = '/reset-password.html';
      }
    });
  }
}

/* ============================================================
   LOGIN EVENTS
   ============================================================ */
function bindLoginEvents() {
  $('#loginYear').textContent = new Date().getFullYear();

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#loginEmail').value.trim();
    const password = $('#loginPassword').value;
    const errorBox = $('#loginError');
    errorBox.hidden = true;
    loading(true);
    try {
      await store.signIn(email, password);
      loading(false);
      toast(`Bienvenido, ${store.getProfile()?.fullName || email}`, 'success');
      showApp();
    } catch (err) {
      loading(false);
      errorBox.hidden = false;
      errorBox.textContent = err.message || 'No se pudo iniciar sesión';
    }
  });

  $('#demoLoginBtn').addEventListener('click', async () => {
    if (!CONFIG.allowDemoMode) return;
    if (!store.isDemo()) {
      setDemoMode(true);
      location.href = `${location.pathname}?demo=1`;
      return;
    }
    $('#loginEmail').value = 'admin@restaurantpro.app';
    $('#loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
  });

  $('#forgotLink').addEventListener('click', async (e) => {
    e.preventDefault();
    const email = $('#loginEmail').value.trim();
    if (!email) { toast('Escribe tu correo primero', 'error'); return; }
    try {
      loading(true);
      const result = await store.resetPassword(email);
      toast(result.demo ? 'Modo demo: no hay correo de recuperación' : 'Te enviamos un correo para restablecer la contraseña', 'success');
    } catch (err) { toast(err.message, 'error'); }
    finally { loading(false); }
  });
}

/* ============================================================
   PWA
   ============================================================ */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('SW no registrado', err));
}

/* ============================================================
   BOOT
   ============================================================ */
async function boot() {
  bindLoginEvents();
  bindShellEvents();
  registerServiceWorker();
  try {
    await store.init();
  } catch (err) {
    console.error(err);
    toast(err.message || 'Error al iniciar', 'error', 6000);
  }

  if (store.isLoggedIn()) {
    booted = true;
    showApp();
  } else {
    showLogin();
  }
}

boot();
