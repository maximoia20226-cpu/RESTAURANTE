import { CONFIG, isSupabaseConfigured } from './config.js';
import { store } from './store.js';
import {
  $, $$, escapeHtml, money, toast, modal, loading, formatDate, timeAgo,
} from './ui.js';

/* ============================================================
   ESTADO
   ============================================================ */
const CART_PREFIX = 'rp_v2_client_cart_';
const TRACK_PREFIX = 'rp_v2_client_track_';
const LAST_TABLE_KEY = 'rp_v2_client_last_table';
const CLOSED_SALE_KEY = 'rp_v2_client_closed_sale';
const PAYMENT_CONFIRMED_AT_PREFIX = 'rp_v2_paid_confirmed_at_';
const SALE_CLOSE_DELAY_MS = 15_000;

const state = {
  slug: CONFIG.defaultSlug,
  token: '',
  restaurant: null,
  table: null,
  categories: [],
  products: [],
  featured: [],
  recommended: [],
  currency: 'USD',
  cart: [],
  category: 'all',
  query: '',
  orderId: null,
  publicToken: null,
  tracking: null,
  pollTimer: null,
  saleCloseTimer: null,
  saleCloseAt: 0,
  saleClosed: false,
  paidMenuClosed: false,
  reviewRating: 0,
  customerName: '',
  notes: '',
};

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const cartKey = () => `${CART_PREFIX}${state.slug}_${state.token || 'browse'}`;
const trackKey = () => `${TRACK_PREFIX}${state.token || 'browse'}`;
const paymentConfirmedAtKey = (orderId) => `${PAYMENT_CONFIRMED_AT_PREFIX}${orderId}`;
const isDemo = () => store.isDemo();
const hasTable = () => Boolean(state.table && state.token);

const FALLBACK_IMG = '/public/img/logo-icon.svg';
const DEFAULT_LOGO = '/public/img/logo.svg';
function defaultLogo(url) {
  const value = String(url || '').trim();
  return !value || value.endsWith(DEFAULT_LOGO) ? FALLBACK_IMG : value;
}
function assetUrl(url, fallback = FALLBACK_IMG) {
  if (!url) return fallback;
  const value = String(url).trim();
  if (!value) return fallback;
  if (/^(https?:|data:|blob:|\/)/i.test(value)) return value;
  return `/${value.replace(/^\.?\//, '')}`;
}

/* ============================================================
   ARRANQUE
   ============================================================ */
function parseLocation() {
  const params = new URLSearchParams(location.search);
  let slug = params.get('slug') || params.get('restaurante') || '';
  let token = params.get('mesa') || params.get('token') || params.get('t') || '';

  // Soporte para /menu/:slug/:token y /carta/:slug/:token en Vercel
  const parts = location.pathname.split('/').filter(Boolean);
  const idx = parts.findIndex((p) => p === 'menu' || p === 'carta');
  if (idx !== -1 && parts.length >= idx + 3) {
    slug = decodeURIComponent(parts[idx + 1]);
    token = decodeURIComponent(parts[idx + 2]);
  } else if (idx !== -1 && parts.length >= idx + 2) {
    slug = decodeURIComponent(parts[idx + 1]);
  }

  if (!slug && !token) {
    try {
      const saved = JSON.parse(localStorage.getItem(LAST_TABLE_KEY) || 'null');
      if (saved?.slug && saved?.token) return { ...saved, fromQr: false };
    } catch { /* sin memoria */ }
  }

  return { slug: slug || CONFIG.defaultSlug, token, fromQr: Boolean(token) };
}

function renderError(error) {
  const app = $('#clientApp');
  const message = error?.message || 'No se pudo abrir la carta';
  app.innerHTML = `<div class="client-error">
    <div class="error-icon">🍽️</div>
    <h2>No pudimos abrir esta carta</h2>
    <p>${escapeHtml(message)}</p>
    <p>Vuelve a escanear el código QR que está en tu mesa o pide ayuda a un mesero.</p>
    <button class="btn btn-primary" id="retryBtn">Reintentar</button>
  </div>`;
  $('#retryBtn')?.addEventListener('click', () => location.reload());
}

function renderClosedSaleScreen() {
  $('#clientApp').innerHTML = `<div class="client-error">
    <div class="error-icon">✅</div>
    <h2>Venta cerrada</h2>
    <p>El pago ya fue confirmado. Puedes volver a abrir la carta para una nueva ronda.</p>
    <button class="btn btn-primary" id="reopenMenuBtn" type="button" style="margin-top:14px">Ver la carta</button>
  </div>`;
  $('#clientCartBar').classList.remove('show');
  $('#reopenMenuBtn')?.addEventListener('click', () => {
    try { localStorage.removeItem(CLOSED_SALE_KEY); localStorage.removeItem(trackKey()); } catch { /* sin memoria */ }
    location.reload();
  });
}

async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  loading(true);
  try {
    await store.init();
  } catch (err) {
    console.warn('No se pudo inicializar el almacén', err);
  }

  const { slug, token, fromQr } = parseLocation();
  state.slug = slug;
  state.token = token;
  let savedTracking = null;
  try { savedTracking = JSON.parse(localStorage.getItem(trackKey()) || 'null'); } catch { /* sin memoria */ }
  let previousSaleClosed = false;
  try { previousSaleClosed = localStorage.getItem(CLOSED_SALE_KEY) === '1'; } catch { /* sin memoria */ }
  if (fromQr) {
    try {
      localStorage.removeItem(trackKey());
      localStorage.removeItem(CLOSED_SALE_KEY);
    } catch { /* sin memoria */ }
    state.paidMenuClosed = false;
  } else {
    state.paidMenuClosed = previousSaleClosed;
  }

  let activeOrder = null;
  try {
    if (token) {
      const resolved = await store.resolveTable(slug, token, savedTracking?.publicToken || null);
      state.restaurant = resolved.restaurant;
      state.table = resolved.table;
      activeOrder = resolved.activeOrder || null;
      localStorage.setItem(LAST_TABLE_KEY, JSON.stringify({ slug, token }));
    } else {
      const menu = await store.getPublicMenu(slug);
      state.restaurant = menu.restaurant;
      state.table = null;
    }

    const menu = await store.getPublicMenu(slug);
    state.restaurant = { ...state.restaurant, ...menu.restaurant };
    state.categories = (menu.categories || []).slice().sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    state.products = (menu.products || []).filter((p) => p.isAvailable !== false);
    state.featured = menu.featured || [];
    state.currency = state.restaurant?.currency || CONFIG.currency || 'USD';

    try {
      const recs = await store.getRecommendations(slug);
      state.recommended = (recs || []).slice(0, 6);
    } catch { state.recommended = []; }

    loadCart();
    restoreTracking();
    if (activeOrder?.id && activeOrder?.publicToken) {
      state.orderId = activeOrder.id;
      state.publicToken = activeOrder.publicToken;
      saveTracking();
    }
    renderShell();
    renderMenu();

    if (state.paidMenuClosed) closePaidMenu();
    if (state.orderId && state.publicToken) {
      await showTracker();
    } else if (state.paidMenuClosed) {
      renderClosedSaleScreen();
    }
  } catch (err) {
    console.warn(err);
    renderError(err);
  } finally {
    loading(false);
  }
}

/* ============================================================
   CARGA LOCAL
   ============================================================ */
function loadCart() {
  try {
    const raw = JSON.parse(localStorage.getItem(cartKey()) || '[]');
    state.cart = (Array.isArray(raw) ? raw : [])
      .map((item) => {
        const product = state.products.find((p) => p.id === item.productId);
        return product ? { ...item, name: product.name, price: product.price, imageUrl: product.imageUrl } : null;
      })
      .filter(Boolean);
  } catch { state.cart = []; }
}

function saveCart() {
  try { localStorage.setItem(cartKey(), JSON.stringify(state.cart)); } catch { /* noop */ }
}

function restoreTracking() {
  try {
    const saved = JSON.parse(localStorage.getItem(trackKey()) || 'null');
    if (saved?.orderId && saved?.publicToken) {
      state.orderId = saved.orderId;
      state.publicToken = saved.publicToken;
      state.customerName = saved.customerName || '';
    }
  } catch { /* noop */ }
}

function saveTracking() {
  try {
    localStorage.setItem(trackKey(), JSON.stringify({
      orderId: state.orderId,
      publicToken: state.publicToken,
      customerName: state.customerName,
      savedAt: new Date().toISOString(),
    }));
  } catch { /* noop */ }
}

function clearTracking() {
  state.orderId = null;
  state.publicToken = null;
  state.tracking = null;
  stopPolling();
  if (state.saleCloseTimer) clearTimeout(state.saleCloseTimer);
  state.saleCloseTimer = null;
  state.saleCloseAt = 0;
  try { localStorage.removeItem(trackKey()); } catch { /* noop */ }
  updateTrackButton();
}

function removeTableFromAddress() {
  const url = new URL(location.href);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'menu' || parts[0] === 'carta') url.pathname = '/cliente';
  ['slug', 'restaurante', 'mesa', 'token', 't'].forEach((key) => url.searchParams.delete(key));
  url.hash = '';
  history.replaceState(history.state, '', `${url.pathname}${url.search}`);
}

function closePaidMenu() {
  const firstClose = !state.paidMenuClosed;
  state.paidMenuClosed = true;
  if (firstClose) {
    try {
      localStorage.setItem(CLOSED_SALE_KEY, '1');
      localStorage.removeItem(cartKey());
    } catch { /* sin memoria */ }
    state.cart = [];
    removeTableFromAddress();
  }
  $('#menuView').hidden = true;
  $('#trackerView').hidden = false;
  $('#backToMenu').hidden = true;
  $('#clientCartBar').classList.remove('show');
  updateWaiterActions();
}

function closeCustomerSale() {
  state.saleCloseTimer = null;
  state.saleCloseAt = 0;
  state.saleClosed = true;
  const closedOrderId = state.orderId;
  clearTracking();
  if (closedOrderId) {
    try { localStorage.removeItem(paymentConfirmedAtKey(closedOrderId)); } catch { /* sin memoria */ }
  }
  try { localStorage.removeItem(LAST_TABLE_KEY); } catch { /* sin memoria */ }
  $('#menuView').hidden = true;
  $('#trackerView').hidden = false;
  $('#backToMenu').hidden = true;
  $('#trackerCallWaiter').hidden = true;
  $('#trackerRequestBill').hidden = true;
  $('#paymentCard').hidden = true;
  $('#reviewCard').hidden = true;
  $('#trackerIcon').textContent = '✅';
  $('#trackerTitle').textContent = 'Cuenta cerrada';
  $('#trackerSubtitle').textContent = 'Gracias por tu visita. Esta sesión ya no admite llamados ni solicitudes de cuenta.';
  $('#trackerStatusBadge').className = 'badge badge-green';
  $('#trackerStatusBadge').textContent = 'Cerrado';
  $('#clientCartBar').classList.remove('show');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ============================================================
   HEADER / SHELL
   ============================================================ */
function renderShell() {
  updateTrackButton();
  const restaurant = state.restaurant || {};
  const logo = $('#clientLogo');
  if (logo) {
    logo.src = defaultLogo(assetUrl(restaurant.logoUrl));
    logo.onerror = () => { logo.src = FALLBACK_IMG; };
  }
  $('#clientRestaurantName').textContent = restaurant.name || CONFIG.brand;
  $('#clientRestaurantSub').textContent = hasTable()
    ? `${state.table.name || `Mesa ${state.table.number}`} · pide desde tu celular`
    : 'Carta digital';
  $('#clientTableBadge').textContent = hasTable()
    ? (state.table.name || `Mesa ${state.table.number}`)
    : 'Sin mesa';
  $('#clientHeroTitle').textContent = hasTable()
    ? '¿Qué te provoca hoy?'
    : 'Explora nuestra carta';
  $('#clientHeroBadge').textContent = state.featured.some((p) => p.modelUrl) ? '✨ Carta 4D' : '✨ Carta digital';

  const callBtn = $('#callWaiterBtn');
  const billBtn = $('#billBtn');
  if (!hasTable()) {
    callBtn.disabled = true;
    billBtn.disabled = true;
    callBtn.style.opacity = '0.45';
    billBtn.style.opacity = '0.45';
  }

  callBtn.addEventListener('click', () => callWaiter('Asistencia'));
  billBtn.addEventListener('click', () => requestBill());
  updateWaiterActions();

  $('#clientSearch').addEventListener('input', (e) => {
    state.query = e.target.value.toLowerCase().trim();
    renderDishes();
  });

  $('#clientCategories').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    state.category = btn.dataset.cat;
    $$('#clientCategories .cat-btn').forEach((el) => el.classList.toggle('active', el === btn));
    renderDishes();
  });

  $('#clientDishes').addEventListener('click', onProductClick);
  $('#clientFeatured').addEventListener('click', onProductClick);
  $('#trackOrderBtn')?.addEventListener('click', () => showTracker());
  $('#viewCartBtn').addEventListener('click', openCartSheet);
  $('#backToMenu').addEventListener('click', backToMenu);
  $('#trackerCallWaiter').addEventListener('click', () => callWaiter('Asistencia'));
  $('#trackerBeer')?.addEventListener('click', () => callWaiter('Otra ronda de cerveza'));
  $('#trackerRequestBill').addEventListener('click', () => requestBill());
  $('#payOnlineBtn').addEventListener('click', openPayment);
  if (planAllows('splitPayments')) $('#splitBillBtn').addEventListener('click', openSplitBill);
  else { const splitBtn = $('#splitBillBtn'); if (splitBtn) splitBtn.hidden = true; }
  $('#submitReviewBtn').addEventListener('click', submitReview);
  $$('#reviewStars button').forEach((btn) => {
    btn.addEventListener('click', () => setReviewStars(Number(btn.dataset.star)));
  });

  if (!hasTable()) {
    const banner = document.createElement('div');
    banner.className = 'browse-banner';
    banner.innerHTML = '👋 Estás viendo la carta. Para pedir, escanea el código QR que está en tu mesa.';
    $('#menuView').prepend(banner);
  } else if (state.table && state.table.status !== 'occupied') {
    // La mesa aún no la abrió el mesero: el cliente puede tocar el timbre.
    const banner = document.createElement('div');
    banner.className = 'browse-banner';
    banner.innerHTML = '🔔 ¿Aún no te atienden? Toca el timbre para que el mesero abra tu mesa. '
      + '<button class="btn btn-primary btn-sm" id="openTableBell" type="button">Llamar mesero</button>';
    $('#menuView').prepend(banner);
    banner.querySelector('#openTableBell').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      await callWaiter('Abrir mesa');
      btn.textContent = 'Mesero avisado ✓';
    });
  }
}

/* ============================================================
   MENÚ
   ============================================================ */
function renderMenu() {
  const cats = $('#clientCategories');
  cats.innerHTML = `
    <button class="cat-btn active" data-cat="all">🍽️ Todo</button>
    ${state.categories.map((c) => `<button class="cat-btn" data-cat="${escapeHtml(c.id)}">${escapeHtml(c.icon || '')} ${escapeHtml(c.name)}</button>`).join('')}
  `;

  const featured = (state.featured.length ? state.featured : state.recommended).slice(0, 8);
  if (featured.length) {
    $('#featuredSection').hidden = false;
    $('#clientFeatured').innerHTML = featured.map((p) => `
      <article class="featured-card" data-product="${escapeHtml(p.id)}">
        <img src="${escapeHtml(assetUrl(p.imageUrl))}" alt="${escapeHtml(p.name)}" loading="lazy">
        <div class="featured-card-body">
          <strong>${escapeHtml(p.name)}</strong>
          <span>${money(p.price, state.currency)}</span>
        </div>
      </article>`).join('');
  } else {
    $('#featuredSection').hidden = true;
  }

  renderDishes();
  updateCartBar();
}

function renderDishes() {
  const visible = state.products.filter((p) => {
    const okCat = state.category === 'all' || p.categoryId === state.category;
    const okQuery = !state.query
      || p.name.toLowerCase().includes(state.query)
      || (p.description || '').toLowerCase().includes(state.query)
      || (p.tags || []).some((t) => String(t).toLowerCase().includes(state.query));
    return okCat && okQuery;
  });

  const activeCat = state.categories.find((c) => c.id === state.category);
  $('#clientMenuTitle').textContent = state.category === 'all' ? 'Nuestra carta' : (activeCat?.name || 'Nuestra carta');
  $('#clientMenuCount').textContent = `${visible.length} plato${visible.length === 1 ? '' : 's'}`;

  $('#clientDishes').innerHTML = visible.length ? visible.map(dishCard).join('') : `
    <div class="empty-state" style="grid-column:1/-1;padding:38px 16px">
      <div class="empty-icon">🔎</div>
      <h3>Sin resultados</h3>
      <p>Prueba con otra categoría o palabra.</p>
    </div>`;
}

function dishCard(p) {
  const tags = [];
  if (p.modelUrl) tags.push('<span class="dish-tag hot">4D</span>');
  if (p.isFeatured) tags.push('<span class="dish-tag hot">Recomendado</span>');
  if ((p.tags || []).some((t) => /vegan|vegetar/i.test(t))) tags.push('<span class="dish-tag veg">Veg</span>');
  const prep = p.prepTime ? `<span class="dish-tag">⏱ ${p.prepTime} min</span>` : '';
  return `<article class="dish-card" data-product="${escapeHtml(p.id)}">
    <img class="dish-img" src="${escapeHtml(assetUrl(p.imageUrl))}" alt="${escapeHtml(p.name)}" loading="lazy">
    <div class="dish-content">
      <div>
        <div class="dish-title">${escapeHtml(p.name)} ${p.modelUrl ? '<span class="dish-4d">4D</span>' : ''}</div>
        <div class="dish-desc">${escapeHtml(p.description || '')}</div>
        <div class="dish-tags">${tags.join('')}${prep}</div>
      </div>
      <div class="dish-footer">
        <span class="dish-price">${money(p.price, state.currency)}</span>
        <button class="btn-add-dish" data-add="${escapeHtml(p.id)}" ${hasTable() ? '' : 'disabled'}>+ Agregar</button>
      </div>
    </div>
  </article>`;
}

function onProductClick(e) {
  const add = e.target.closest('[data-add]');
  if (add) {
    e.stopPropagation();
    if (!hasTable()) { toast('Escanea el QR de tu mesa para pedir', 'info'); return; }
    const product = state.products.find((p) => p.id === add.dataset.add);
    if (product) {
      addToCart(product, 1);
      toast(`${product.name} agregado`, 'success', 1600);
    }
    return;
  }
  const card = e.target.closest('[data-product]');
  if (!card) return;
  const product = state.products.find((p) => p.id === card.dataset.product);
  if (product) openProduct(product);
}

/* ============================================================
   DETALLE DE PRODUCTO
   ============================================================ */
function openProduct(product) {
  let qty = 1;

  const media = product.modelUrl
    ? `<div style="position:relative">
         <model-viewer src="${escapeHtml(product.modelUrl)}" alt="${escapeHtml(product.name)}" camera-controls auto-rotate ar ar-modes="webxr scene-viewer quick-look" shadow-intensity="1.4" shadow-softness="0.85" exposure="1.15" tone-mapping="aces" interaction-prompt="none" touch-action="pan-y" loading="lazy"></model-viewer>
         <div style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 45%, transparent 50%, rgba(20,10,0,.32) 100%)"></div>
         <button type="button" id="expandModelBtn" aria-label="Ver el modelo en pantalla completa" style="position:absolute;top:10px;right:10px;z-index:2;border:0;border-radius:10px;padding:7px 10px;background:rgba(10,12,18,.62);color:#fff;font-size:.75rem;cursor:pointer">⤢ Pantalla completa</button>
       </div>`
    : product.videoUrl
      ? `<video src="${escapeHtml(product.videoUrl)}" controls playsinline poster="${escapeHtml(assetUrl(product.imageUrl, ''))}"></video>`
      : `<img src="${escapeHtml(assetUrl(product.imageUrl))}" alt="${escapeHtml(product.name)}">`;
  const extraVideo = product.modelUrl && product.videoUrl
    ? `<video src="${escapeHtml(product.videoUrl)}" controls playsinline preload="metadata" poster="${escapeHtml(assetUrl(product.imageUrl, ''))}" style="width:100%;border-radius:14px;margin-top:10px;background:#000"></video>`
    : '';

  const meta = [];
  if (product.prepTime) meta.push(`<div><span>Preparación</span><strong>${product.prepTime} min</strong></div>`);
  if ((product.ingredients || []).length) meta.push(`<div><span>Ingredientes</span><strong>${escapeHtml(product.ingredients.join(', '))}</strong></div>`);
  if ((product.allergens || []).length) meta.push(`<div><span>Alérgenos</span><strong>${escapeHtml(product.allergens.join(', '))}</strong></div>`);
  if ((product.tags || []).length) meta.push(`<div><span>Etiquetas</span><strong>${escapeHtml(product.tags.join(', '))}</strong></div>`);

  const overlay = modal.open({
    title: product.modelUrl ? 'Vista 4D' : 'Detalle del plato',
    size: 'md',
    body: `
      <div class="product-detail-media">${media}</div>
      ${extraVideo}
      <div class="product-detail-title">
        <h3>${escapeHtml(product.name)}</h3>
        <span class="product-detail-price">${money(product.price, state.currency)}</span>
      </div>
      <p class="product-detail-desc">${escapeHtml(product.description || 'Sin descripción.')}</p>
      ${meta.length ? `<div class="product-detail-meta">${meta.join('')}</div>` : ''}
      <div class="form-group" style="margin:0 0 12px">
        <label class="form-label">Nota para la cocina (opcional)</label>
        <input class="form-input plain" id="detailNote" placeholder="Ej. sin cebolla, término medio…">
      </div>
      <div class="flex items-center" style="justify-content:space-between;gap:12px">
        <div class="qty-stepper">
          <button type="button" id="qtyMinus">−</button>
          <span id="qtyValue">1</span>
          <button type="button" id="qtyPlus">+</button>
        </div>
        <span class="text-muted" style="font-size:.78rem">Total: <b id="detailTotal" style="color:#fff">${money(product.price, state.currency)}</b></span>
      </div>
    `,
    footer: `<button class="btn btn-secondary" data-modal-close>Volver</button>
             <button class="btn btn-primary" id="addDetailBtn" ${hasTable() ? '' : 'disabled'}>Agregar al pedido</button>`,
  });

  const refresh = () => {
    $('#qtyValue').textContent = qty;
    $('#detailTotal').textContent = money(product.price * qty, state.currency);
  };

  overlay.querySelector('#expandModelBtn')?.addEventListener('click', () => openModelFullscreen(product));

  overlay.querySelector('#qtyMinus').addEventListener('click', () => { qty = Math.max(1, qty - 1); refresh(); });
  overlay.querySelector('#qtyPlus').addEventListener('click', () => { qty = Math.min(20, qty + 1); refresh(); });
  overlay.querySelector('#addDetailBtn').addEventListener('click', () => {
    if (!hasTable()) { toast('Escanea el QR de tu mesa para pedir', 'info'); return; }
    addToCart(product, qty, $('#detailNote').value.trim());
    modal.close();
    toast(`${qty}× ${product.name} agregado`, 'success', 1600);
  });
}

/* ============================================================
   VISTA 4D A PANTALLA COMPLETA
   ============================================================ */
function openModelFullscreen(product) {
  document.getElementById('modelFullscreen')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'modelFullscreen';
  wrap.style.cssText = "position:fixed;inset:0;z-index:10000;background:#2b1d12 url('/public/img/table-wood.jpg') center / cover no-repeat;display:flex;flex-direction:column";
  wrap.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:calc(10px + env(safe-area-inset-top)) 14px 8px">
      <strong style="color:#fff;font-size:.95rem;text-shadow:0 1px 4px rgba(0,0,0,.65)">${escapeHtml(product.name)} · Vista 4D</strong>
      <button type="button" id="closeModelFullscreen" aria-label="Cerrar" style="border:0;border-radius:50%;width:38px;height:38px;font-size:1.2rem;background:rgba(20,22,30,.85);color:#fff;cursor:pointer">×</button>
    </div>
    <model-viewer src="${escapeHtml(product.modelUrl)}" alt="${escapeHtml(product.name)}" camera-controls auto-rotate ar ar-modes="webxr scene-viewer quick-look" shadow-intensity="1.4" shadow-softness="0.85" exposure="1.15" tone-mapping="aces" interaction-prompt="none" touch-action="pan-y" style="flex:1;width:100%;min-height:0"></model-viewer>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px calc(14px + env(safe-area-inset-bottom));background:linear-gradient(0deg, rgba(10,6,2,.78), rgba(10,6,2,.2) 70%, transparent)">
      <div style="color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.65);min-width:0">
        <strong style="font-size:.95rem;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(product.name)}</strong>
        <div style="font-size:.8rem;opacity:.9">${money(product.price, state.currency)} · gira el plato con el dedo</div>
      </div>
      <button type="button" id="fsAddOrder" style="flex:0 0 auto;border:0;border-radius:14px;padding:12px 18px;background:#ff7a1a;color:#fff;font-weight:700;font-size:.9rem;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.35)">Agregar al pedido</button>
    </div>
  `;
  document.body.appendChild(wrap);
  document.body.style.overflow = 'hidden';
  const close = () => { wrap.remove(); document.body.style.overflow = ''; };
  wrap.querySelector('#closeModelFullscreen').addEventListener('click', close);
  wrap.querySelector('#fsAddOrder').addEventListener('click', () => {
    if (!hasTable()) { toast('Escanea el QR de tu mesa para pedir', 'info'); return; }
    addToCart(product, 1, '');
    close();
    toast(`${product.name} agregado`, 'success', 1600);
  });
}

/* ============================================================
   CARRITO
   ============================================================ */
function addToCart(product, qty = 1, notes = '') {
  const existing = state.cart.find((i) => i.productId === product.id);
  if (existing) {
    existing.quantity += qty;
    if (notes) existing.notes = notes;
  } else {
    state.cart.push({
      productId: product.id,
      name: product.name,
      price: Number(product.price),
      imageUrl: product.imageUrl,
      quantity: qty,
      notes: notes || '',
    });
  }
  saveCart();
  updateCartBar();
}

function changeQty(productId, delta) {
  const item = state.cart.find((i) => i.productId === productId);
  if (!item) return;
  item.quantity += delta;
  if (item.quantity <= 0) state.cart = state.cart.filter((i) => i.productId !== productId);
  saveCart();
  updateCartBar();
}

function cartTotals() {
  const subtotal = round2(state.cart.reduce((s, i) => s + Number(i.price) * i.quantity, 0));
  const taxRate = Number(state.restaurant?.taxRate || 0);
  const serviceRate = Number(state.restaurant?.serviceCharge || 0);
  const tax = round2(subtotal * taxRate / 100);
  const service = round2(subtotal * serviceRate / 100);
  return { subtotal, tax, service, total: round2(subtotal + tax + service) };
}

function updateCartBar() {
  const bar = $('#clientCartBar');
  const count = state.cart.reduce((s, i) => s + i.quantity, 0);
  const trackerVisible = $('#trackerView') && !$('#trackerView').hidden;
  if (!count || trackerVisible) { bar.classList.remove('show'); return; }
  const { total } = cartTotals();
  $('#clientCartCount').textContent = `${count} producto${count === 1 ? '' : 's'}`;
  $('#clientCartTotal').textContent = money(total, state.currency);
  bar.classList.add('show');
}

function updateTrackButton() {
  const btn = $('#trackOrderBtn');
  if (!btn) return;
  const trackerVisible = $('#trackerView') && !$('#trackerView').hidden;
  btn.hidden = !state.orderId || trackerVisible;
}

function openCartSheet() {
  if (!state.cart.length) { toast('Tu pedido está vacío', 'info'); return; }

  const overlay = modal.open({
    title: 'Tu pedido',
    size: 'md',
    body: `
      <div class="sheet-handle"></div>
      <div class="sheet-items" id="sheetItems"></div>
      <div class="sheet-form">
        <input id="clientName" placeholder="Tu nombre (opcional)" value="${escapeHtml(state.customerName || '')}" autocomplete="name">
        <textarea id="clientNotes" placeholder="Notas para la cocina: alergias, sin cebolla, etc.">${escapeHtml(state.notes || '')}</textarea>
      </div>
      <div class="sheet-totals" id="sheetTotals"></div>
    `,
    footer: `<button class="btn btn-secondary" data-modal-close>Seguir eligiendo</button>
             ${state.table && state.table.status !== 'occupied' ? `<button class="btn btn-secondary w-full" id="cartCallWaiter" type="button" style="margin-bottom:8px">🔔 Llamar al mesero para abrir la mesa</button>` : ''}
        <button class="btn btn-submit-order" id="submitOrder" ${hasTable() ? '' : 'disabled'}>Enviar pedido</button>`,
  });

  const refresh = () => {
    const box = $('#sheetItems');
    if (!state.cart.length) {
      box.innerHTML = `<div class="empty-state" style="padding:22px 10px"><div class="empty-icon">🛒</div><p>Tu pedido está vacío.</p></div>`;
    } else {
      box.innerHTML = state.cart.map((item) => `
        <div class="sheet-row">
          <div class="sheet-row-info">
            <strong>${escapeHtml(item.name)}</strong>
            <span>${money(item.price, state.currency)} c/u${item.notes ? ` · ${escapeHtml(item.notes)}` : ''}</span>
          </div>
          <div class="sheet-qty">
            <button type="button" data-dec="${escapeHtml(item.productId)}">−</button>
            <b>${item.quantity}</b>
            <button type="button" data-inc="${escapeHtml(item.productId)}">+</button>
          </div>
          <span class="sheet-row-price">${money(item.price * item.quantity, state.currency)}</span>
          <button type="button" class="sheet-remove" data-remove="${escapeHtml(item.productId)}" title="Quitar">×</button>
        </div>`).join('');
    }

    const t = cartTotals();
    $('#sheetTotals').innerHTML = `
      <div class="sheet-total-row"><span>Subtotal</span><strong>${money(t.subtotal, state.currency)}</strong></div>
      <div class="sheet-total-row"><span>Impuesto (${Number(state.restaurant?.taxRate || 0)}%)</span><strong>${money(t.tax, state.currency)}</strong></div>
      ${Number(state.restaurant?.serviceCharge) ? `<div class="sheet-total-row"><span>Servicio (${Number(state.restaurant.serviceCharge)}%)</span><strong>${money(t.service, state.currency)}</strong></div>` : ''}
      <div class="sheet-total-row grand"><span>Total</span><strong>${money(t.total, state.currency)}</strong></div>
    `;

    const submit = $('#submitOrder');
    if (submit) submit.disabled = !state.cart.length || !hasTable();
  };

  overlay.querySelector('#sheetItems').addEventListener('click', (e) => {
    const inc = e.target.closest('[data-inc]');
    const dec = e.target.closest('[data-dec]');
    const rem = e.target.closest('[data-remove]');
    if (inc) changeQty(inc.dataset.inc, 1);
    else if (dec) changeQty(dec.dataset.dec, -1);
    else if (rem) {
      state.cart = state.cart.filter((i) => i.productId !== rem.dataset.remove);
      saveCart();
      updateCartBar();
    } else return;
    refresh();
  });

  overlay.querySelector('#submitOrder').addEventListener('click', submitOrder);
  overlay.querySelector('#cartCallWaiter')?.addEventListener('click', () => callWaiter('Abrir mesa'));
  refresh();
}

async function submitOrder() {
  if (!state.cart.length) { toast('Agrega al menos un producto', 'error'); return; }
  if (!hasTable()) { toast('Escanea el QR de tu mesa para pedir', 'error'); return; }

  const customerName = $('#clientName')?.value.trim() || '';
  const notes = $('#clientNotes')?.value.trim() || '';
  state.customerName = customerName;
  state.notes = notes;

  loading(true);
  try {
    const result = await store.placeQrOrder({
      slug: state.slug,
      token: state.token,
      customerName: customerName || null,
      notes: notes || null,
      items: state.cart.map((i) => ({ productId: i.productId, quantity: i.quantity, notes: i.notes || null })),
    });

    if (state.saleCloseTimer) clearTimeout(state.saleCloseTimer);
    state.saleCloseTimer = null;
    state.saleCloseAt = 0;
    state.saleClosed = false;
    state.orderId = result.orderId;
    state.publicToken = result.publicToken;
    saveTracking();
    updateTrackButton();
    state.cart = [];
    saveCart();
    modal.close();
    updateCartBar();
    toast(`Pedido #${result.orderNumber} enviado · el mesero lo confirmará`, 'success', 4200);
    await showTracker();
  } catch (err) {
    console.error(err);
    toast(err.message || 'No se pudo enviar el pedido', 'error', 5200);
  } finally {
    loading(false);
  }
}

/* ============================================================
   SEGUIMIENTO
   ============================================================ */
async function showTracker() {
  if (!state.orderId || !state.publicToken) return;
  $('#menuView').hidden = true;
  $('#trackerView').hidden = false;
  $('#clientCartBar').classList.remove('show');
  updateTrackButton();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  await refreshTracking();
  if (!state.saleClosed && state.orderId && state.publicToken) startPolling();
}

function backToMenu() {
  if (state.saleClosed || state.paidMenuClosed) return;
  $('#trackerView').hidden = true;
  $('#menuView').hidden = false;
  if (state.orderId && state.publicToken) startPolling();
  else stopPolling();
  updateTrackButton();
  updateCartBar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startPolling() {
  stopPolling();
  if (state.saleClosed || !state.orderId || !state.publicToken) return;
  state.pollTimer = setInterval(() => {
    if (document.hidden) return;
    refreshTracking().catch(() => {});
  }, 9000);
}

function stopPolling() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = null;
}

async function refreshTracking() {
  if (!state.orderId || !state.publicToken) return;
  const requestedOrderId = state.orderId;
  const requestedPublicToken = state.publicToken;
  try {
    const data = await store.getOrderTracking(requestedOrderId, requestedPublicToken);
    if (state.saleClosed || state.orderId !== requestedOrderId || state.publicToken !== requestedPublicToken) return;
    state.tracking = data;
    renderTracker();
  } catch (err) {
    if (state.saleClosed || state.orderId !== requestedOrderId || state.publicToken !== requestedPublicToken) return;
    console.warn('Seguimiento no disponible', err);
    if (/no encontrado/i.test(err.message || '')) {
      clearTracking();
      backToMenu();
      toast('Ese pedido ya no está disponible', 'info');
    }
  }
}

function trackingStep(tracking) {
  if (isOrderPaid(tracking)) return 4;
  const order = tracking?.order || {};
  if (order.kitchenStatus === 'served' || order.status === 'served' || order.status === 'completed') return 3;
  if (order.kitchenStatus === 'ready' || order.status === 'ready') return 2;
  if (order.kitchenStatus === 'preparing' || order.status === 'preparing' || order.status === 'confirmed') return 1;
  return 0;
}

function isOrderPaid(tracking = state.tracking) {
  const order = tracking?.order || {};
  const paid = Number(tracking?.paid || 0);
  const total = Number(order.total || 0);
  return order.paymentStatus === 'paid'
    || tracking?.mobilePaymentStatus === 'completed'
    || (total > 0 && paid >= total);
}

function planAllows(name) {
  const features = state.restaurant?.features;
  if (!features || features[name] === undefined) return true;
  return features[name] !== false;
}

function updateWaiterActions() {
  const disabled = !hasTable() || state.saleClosed || state.paidMenuClosed || isOrderPaid();
  ['#callWaiterBtn', '#billBtn', '#trackerCallWaiter', '#trackerRequestBill', '#splitBillBtn']
    .forEach((selector) => {
      const button = $(selector);
      if (!button) return;
      button.disabled = disabled;
      button.style.opacity = disabled ? '0.45' : '';
    });
}

const STEPS = [
  { icon: '🧾', title: 'Pedido recibido', desc: 'La cocina ya tiene tu comanda.' },
  { icon: '👨‍🍳', title: 'En preparación', desc: 'Estamos cocinando tu pedido.' },
  { icon: '✅', title: '¡Listo!', desc: 'Tu pedido está listo para servir.' },
  { icon: '🍽️', title: '¡Buen provecho!', desc: 'Disfruta tu comida. Cuando quieras, pide la cuenta.' },
  { icon: '💳', title: 'Pedido pagado', desc: '¡Gracias por tu visita!' },
];

const HERO = [
  { icon: '🧾', title: 'Pedido recibido', subtitle: 'La cocina ya está revisando tu comanda.' },
  { icon: '👨‍🍳', title: 'Preparando tu pedido', subtitle: 'Te avisaremos cuando esté listo.' },
  { icon: '✅', title: '¡Tu pedido está listo!', subtitle: 'Un mesero lo llevará a tu mesa en un momento.' },
  { icon: '🍽️', title: '¡Buen provecho!', subtitle: 'Puedes pedir más o solicitar la cuenta.' },
  { icon: '💳', title: 'Pedido pagado', subtitle: 'Gracias por elegirnos. ¡Vuelve pronto!' },
];

function renderTracker() {
  const tracking = state.tracking;
  if (!tracking || state.saleClosed) return;
  const order = tracking.order || {};
  const items = tracking.items || order.items || [];
  const paid = Number(tracking.paid || 0);
  const total = Number(order.total || 0);
  const remaining = Math.max(round2(total - paid), 0);
  const step = trackingStep(tracking);

  $('#trackerStatusBadge').className = `badge ${step === 4 ? 'badge-green' : step === 2 ? 'badge-green' : step === 1 ? 'badge-blue' : 'badge-orange'}`;
  $('#trackerStatusBadge').textContent = step === 4 ? 'Pagado' : step === 3 ? 'Servido' : step === 2 ? 'Listo' : step === 1 ? 'En preparación' : 'Recibido';

  $('#trackerIcon').textContent = HERO[step].icon;
  $('#trackerTitle').textContent = HERO[step].title;
  $('#trackerSubtitle').textContent = HERO[step].subtitle;
  const hora = order.createdAt ? new Date(order.createdAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' }) : '';
  $('#trackerOrderPill').textContent = `Pedido #${order.orderNumber || '—'}${hora ? ` · ${hora}` : ''}`;

  $('#trackerTimeline').innerHTML = STEPS.map((s, i) => {
    const cls = i < step ? 'done' : i === step ? 'active' : '';
    return `<div class="timeline-step ${cls}">
      <div class="timeline-dot">${i < step ? '✓' : s.icon}</div>
      <div class="timeline-info"><strong>${s.title}</strong><span>${s.desc}</span></div>
    </div>`;
  }).join('');

  $('#trackerTotal').textContent = remaining > 0 ? `Por pagar ${money(remaining, state.currency)}` : 'Pagado';
  $('#trackerItems').innerHTML = items.length ? items.map((i) => `
    <div class="tracker-item">
      <span><b>${i.quantity}×</b>${escapeHtml(i.productName)}${i.notes ? ` <span class="text-muted" style="font-size:.7rem">· ${escapeHtml(i.notes)}</span>` : ''}</span>
      <span>${money(Number(i.unitPrice) * Number(i.quantity), state.currency)}</span>
    </div>`).join('') : '<p class="text-muted" style="font-size:.82rem">Sin ítems.</p>';

  $('#trackerSummary').innerHTML = `
    <div class="tracker-summary-row"><span>Subtotal</span><strong>${money(order.subtotal, state.currency)}</strong></div>
    <div class="tracker-summary-row"><span>Impuesto</span><strong>${money(order.tax, state.currency)}</strong></div>
    ${Number(order.serviceCharge) ? `<div class="tracker-summary-row"><span>Servicio</span><strong>${money(order.serviceCharge, state.currency)}</strong></div>` : ''}
    ${Number(order.tip) ? `<div class="tracker-summary-row"><span>Propina</span><strong>${money(order.tip, state.currency)}</strong></div>` : ''}
    ${Number(order.discount) ? `<div class="tracker-summary-row"><span>Descuento</span><strong>-${money(order.discount, state.currency)}</strong></div>` : ''}
    <div class="tracker-summary-row total"><span>Total</span><strong>${money(total, state.currency)}</strong></div>
  `;

  const paidEl = $('#paymentStatusBadge');
  const paymentPending = tracking.mobilePaymentStatus === 'pending';
  const paymentRejected = tracking.mobilePaymentStatus === 'failed';
  const fullyPaid = isOrderPaid(tracking);
  paidEl.className = `badge ${fullyPaid ? 'badge-green' : 'badge-orange'}`;
  paidEl.textContent = fullyPaid ? 'Pagado' : paymentPending ? 'Verificación pendiente' : paid > 0 ? 'Pago parcial' : paymentRejected ? 'Comprobante rechazado' : 'Sin pagar';

  $('#paymentHelp').textContent = fullyPaid
    ? '¡Pago completado! Gracias por tu visita.'
    : paymentPending
      ? 'Recibimos tu comprobante. El administrador verificará el pago antes de confirmarlo.'
      : paymentRejected
        ? 'El último comprobante fue rechazado. Verifica los datos y envía uno nuevo.'
        : paid > 0
          ? `Has pagado ${money(paid, state.currency)}. Falta ${money(remaining, state.currency)}.`
          : 'Puedes pagar con Pago Móvil o solicitar la cuenta al mesero.';

  const mobilePaymentEnabled = Boolean(state.restaurant?.mobilePayment?.enabled);
  $('#payOnlineBtn').textContent = paymentPending
    ? '⏳ Comprobante en revisión'
    : mobilePaymentEnabled
      ? paymentRejected ? '📱 Reenviar comprobante' : `📱 Pago Móvil · ${money(remaining, state.currency)}`
      : paid > 0 ? `💳 Pagar ${money(remaining, state.currency)}` : '💳 Pagar en línea';
  $('#payOnlineBtn').disabled = fullyPaid || paymentPending;
  updateWaiterActions();
  if (fullyPaid) {
    closePaidMenu();
    scheduleCustomerSaleClose(order.paidAt);
  }

  const reviewCard = $('#reviewCard');
  const reviewable = planAllows('reviews') && step >= 3 && !isReviewed(order.id) && !order.reviewedAt;
  reviewCard.hidden = !reviewable;
  if (reviewable) {
    $('#reviewComment').value = localStorage.getItem(`rp_v2_review_comment_${order.id}`) || '';
    setReviewStars(Number(localStorage.getItem(`rp_v2_review_stars_${order.id}`) || 0));
  }
}

function scheduleCustomerSaleClose(paidAtValue) {
  if (state.saleClosed) return;
  const key = paymentConfirmedAtKey(state.orderId);
  let paidAt = Date.parse(paidAtValue || '');
  if (!Number.isFinite(paidAt)) {
    try { paidAt = Date.parse(localStorage.getItem(key) || ''); } catch { /* sin memoria */ }
    if (!Number.isFinite(paidAt)) {
      paidAt = Date.now();
      try { localStorage.setItem(key, new Date(paidAt).toISOString()); } catch { /* sin memoria */ }
    }
  } else {
    try { localStorage.setItem(key, new Date(paidAt).toISOString()); } catch { /* sin memoria */ }
  }
  const closeAt = paidAt + SALE_CLOSE_DELAY_MS;
  if (state.saleCloseAt !== closeAt) {
    if (state.saleCloseTimer) clearTimeout(state.saleCloseTimer);
    state.saleCloseAt = closeAt;
  }
  if (Date.now() >= closeAt) {
    closeCustomerSale();
    return;
  }
  if (!state.saleCloseTimer) {
    state.saleCloseTimer = setTimeout(closeCustomerSale, closeAt - Date.now());
  }
}

function isReviewed(orderId) {
  if (!orderId) return true;
  return localStorage.getItem(`rp_v2_reviewed_${orderId}`) === '1';
}

function setReviewStars(n) {
  state.reviewRating = n;
  $$('#reviewStars button').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.star) <= n);
  });
}

async function submitReview() {
  const orderId = state.tracking?.order?.id;
  if (!orderId) return;
  if (!state.reviewRating) { toast('Elige una calificación de 1 a 5 estrellas', 'error'); return; }
  const comment = $('#reviewComment').value.trim();
  loading(true);
  try {
    await store.submitReview({
      slug: state.slug,
      orderId,
      publicToken: state.publicToken,
      rating: state.reviewRating,
      comment: comment || null,
      customerName: state.customerName || state.tracking?.order?.customerName || null,
    });
    localStorage.setItem(`rp_v2_reviewed_${orderId}`, '1');
    $('#reviewCard').hidden = true;
    toast('¡Gracias por tu reseña!', 'success', 4200);
    await refreshTracking();
  } catch (err) {
    toast(err.message || 'No se pudo enviar la reseña', 'error');
  } finally {
    loading(false);
  }
}

/* ============================================================
   LLAMADOS
   ============================================================ */
async function callWaiter(reason = 'Asistencia') {
  if (state.saleClosed || state.paidMenuClosed || isOrderPaid()) { toast('El pago ya fue confirmado. No se pueden enviar llamados ni pedir la cuenta.', 'info'); return; }
  if (!hasTable()) { toast('Escanea el QR de tu mesa para llamar al mesero', 'info'); return; }
  try {
    loading(true);
    await store.callWaiter(state.slug, state.token, reason);
    toast('Un mesero viene en camino 🔔', 'success', 4000);
  } catch (err) {
    toast(err.message || 'No se pudo llamar al mesero', 'error');
  } finally {
    loading(false);
  }
}

async function requestBill() {
  if (state.saleClosed || state.paidMenuClosed || isOrderPaid()) { toast('El pago ya fue confirmado. No se pueden enviar llamados ni pedir la cuenta.', 'info'); return; }
  if (!hasTable()) { toast('Escanea el QR de tu mesa para pedir la cuenta', 'info'); return; }
  try {
    loading(true);
    await store.requestBill(state.slug, state.token);
    toast('Pedido de cuenta enviado. Un mesero te atenderá 🧾', 'success', 4500);
  } catch (err) {
    toast(err.message || 'No se pudo pedir la cuenta', 'error');
  } finally {
    loading(false);
  }
}

/* ============================================================
   PAGOS
   ============================================================ */
async function openPayment() {
  const tracking = state.tracking;
  if (!tracking) return;
  if (isOrderPaid(tracking)) { toast('Este pedido ya está pagado', 'success'); return; }
  const order = tracking.order;
  const paid = Number(tracking.paid || 0);
  const total = Number(order.total || 0);
  const remaining = Math.max(round2(total - paid), 0);

  if (remaining <= 0) { toast('Este pedido ya está pagado', 'success'); return; }

  if (isDemo()) return openDemoPayment(order, remaining);
  if (state.restaurant?.mobilePayment?.enabled) return openMobilePayment(order, remaining);
  if (isSupabaseConfigured() && CONFIG.stripePublishableKey) return openStripePayment(order, remaining);
  return openPaymentUnavailable(remaining);
}

function openMobilePayment(order, remaining) {
  const payment = state.restaurant.mobilePayment;
  const overlay = modal.open({
    title: 'Pago Móvil',
    size: 'sm',
    body: `
      <div class="payment-stats" style="margin-bottom:12px">
        <span>Pedido <b>#${escapeHtml(order.orderNumber || '—')}</b></span>
        <span>Saldo <b>${money(remaining, state.currency)}</b></span>
      </div>
      <div class="tracker-note" style="margin-bottom:14px">
        <span>🏦</span>
        <span>Realiza el pago desde tu banco y luego adjunta el capture. El pedido no se marcará pagado hasta que el administrador lo verifique.</span>
      </div>
      <div class="settings-card" style="margin-bottom:14px">
        <div class="settings-row"><span class="label">Banco</span><strong>${escapeHtml(payment.bank || '—')}</strong></div>
        <div class="settings-row"><span class="label">Teléfono</span><strong>${escapeHtml(payment.phone || '—')}</strong></div>
        <div class="settings-row"><span class="label">Cédula / RIF</span><strong>${escapeHtml(payment.idNumber || '—')}</strong></div>
        <div class="settings-row"><span class="label">Titular</span><strong>${escapeHtml(payment.accountHolder || '—')}</strong></div>
        <div class="settings-row"><span class="label">Monto</span><strong>${money(remaining, state.currency)}</strong></div>
      </div>
      <form id="mobilePaymentForm">
        <div class="form-group">
          <label class="form-label" for="mobilePaymentReference">Número de referencia (opcional)</label>
          <input class="form-input plain" id="mobilePaymentReference" name="reference" maxlength="80" autocomplete="off">
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label" for="mobilePaymentProof">Capture o imagen del comprobante</label>
          <input class="form-input plain" id="mobilePaymentProof" name="proof" type="file" accept="image/jpeg,image/png,image/webp" required>
          <div class="form-hint">JPG, PNG o WEBP · máximo 5 MB</div>
        </div>
      </form>
    `,
    footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button>
             <button class="btn btn-success" id="submitMobilePayment">Enviar comprobante</button>`,
  });

  overlay.querySelector('#submitMobilePayment').addEventListener('click', async () => {
    const form = overlay.querySelector('#mobilePaymentForm');
    if (!form.reportValidity()) return;
    const file = form.elements.proof.files?.[0];
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5242880) {
      toast('Adjunta una imagen JPG, PNG o WEBP de hasta 5 MB', 'error');
      return;
    }

    try {
      loading(true);
      await store.submitMobilePaymentProof(
        order.id,
        state.publicToken,
        state.restaurant.id,
        file,
        form.elements.reference.value,
      );
      modal.close();
      toast('Comprobante enviado. El administrador verificará tu pago.', 'success', 5000);
      await refreshTracking();
    } catch (error) {
      toast(error.message || 'No se pudo enviar el comprobante', 'error', 5000);
    } finally {
      loading(false);
    }
  });
}

function openPaymentUnavailable(remaining) {
  const overlay = modal.open({
    title: 'Pago en línea',
    size: 'sm',
    body: `<div class="empty-state" style="padding:14px 0 4px">
      <div class="empty-icon">💳</div>
      <h3>Pago en línea no configurado</h3>
      <p>El administrador aún no configuró Pago Móvil. Puedes pedir la cuenta al mesero para pagar en efectivo o con tarjeta.</p>
      <p class="text-muted" style="font-size:.78rem">Saldo pendiente: <b style="color:#fff">${money(remaining, state.currency)}</b></p>
    </div>`,
    footer: `<button class="btn btn-secondary" data-modal-close>Cerrar</button>
             <button class="btn btn-primary" id="askBillBtn">Pedir la cuenta</button>`,
  });
  overlay.querySelector('#askBillBtn').addEventListener('click', () => { modal.close(); requestBill(); });
}

function openDemoPayment(order, remaining) {
  let method = 'card';
  const methods = [
    ['card', '💳 Tarjeta'],
    ['cash', '💵 Efectivo'],
    ['qr', '📱 QR / billetera'],
    ['online', '🌐 Pago en línea'],
  ];

  const overlay = modal.open({
    title: 'Pagar pedido',
    size: 'sm',
    body: `
      <div class="payment-stats" style="margin-bottom:12px">
        <span>Pedido <b>#${order.orderNumber}</b></span>
        <span>Saldo <b>${money(remaining, state.currency)}</b></span>
      </div>
      <div class="form-group">
        <label class="form-label">Método de pago</label>
        <div class="filter-pills" id="payMethods">
          ${methods.map(([v, l]) => `<button type="button" class="filter-pill ${v === method ? 'active' : ''}" data-method="${v}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="tracker-note" style="margin-bottom:0">
        <span>ℹ️</span>
        <span>Estás en modo demostración: el pago se registra localmente para que puedas probar todo el flujo.</span>
      </div>
    `,
    footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button>
             <button class="btn btn-success" id="confirmPay">Pagar ${money(remaining, state.currency)}</button>`,
  });

  overlay.querySelector('#payMethods').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-method]');
    if (!btn) return;
    method = btn.dataset.method;
    overlay.querySelectorAll('[data-method]').forEach((el) => el.classList.toggle('active', el === btn));
  });

  overlay.querySelector('#confirmPay').addEventListener('click', async () => {
    loading(true);
    try {
      await store.addPayment(order.id, remaining, method, 'Pago del cliente');
      toast('Pago registrado. ¡Gracias!', 'success', 4200);
      modal.close();
      await refreshTracking();
    } catch (err) {
      toast(err.message || 'No se pudo registrar el pago', 'error');
    } finally {
      loading(false);
    }
  });
}

async function loadStripeJs() {
  if (window.Stripe) return window.Stripe;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.stripe.com/v3/';
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('No se pudo cargar Stripe'));
    document.head.appendChild(script);
  });
  return window.Stripe;
}

async function openStripePayment(order, remaining) {
  const overlay = modal.open({
    title: 'Pago seguro con tarjeta',
    size: 'sm',
    body: `
      <div class="payment-stats" style="margin-bottom:8px">
        <span>Pedido <b>#${order.orderNumber}</b></span>
        <span>Total <b>${money(remaining, state.currency)}</b></span>
      </div>
      <div id="stripePaymentElement"><div class="client-spinner" style="margin:14px auto"></div></div>
      <p class="form-hint">Pago procesado por Stripe. No guardamos los datos de tu tarjeta.</p>
    `,
    footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button>
             <button class="btn btn-success" id="stripePayBtn" disabled>Pagar ${money(remaining, state.currency)}</button>`,
  });

  try {
    const Stripe = await loadStripeJs();
    const response = await fetch(`${CONFIG.supabaseUrl}/functions/v1/create-payment-intent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: CONFIG.supabaseAnonKey,
        Authorization: `Bearer ${CONFIG.supabaseAnonKey}`,
      },
      body: JSON.stringify({ orderId: order.id, publicToken: state.publicToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || data.error || 'No se pudo iniciar el pago');
    }

    const stripe = Stripe(CONFIG.stripePublishableKey);
    const elements = stripe.elements({ clientSecret: data.clientSecret });
    const paymentElement = elements.create('payment');
    paymentElement.mount('#stripePaymentElement');

    const payBtn = $('#stripePayBtn');
    payBtn.disabled = false;
    payBtn.addEventListener('click', async () => {
      payBtn.disabled = true;
      payBtn.textContent = 'Procesando…';
      const { error } = await stripe.confirmPayment({ elements, redirect: 'if_required' });
      if (error) {
        toast(error.message || 'El pago no se completó', 'error', 5000);
        payBtn.disabled = false;
        payBtn.textContent = `Pagar ${money(remaining, state.currency)}`;
        return;
      }
      modal.close();
      toast('Pago aprobado. ¡Gracias!', 'success', 4500);
      // El webhook registra el pago; refrescamos varias veces por si tarda un segundo.
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 1600));
        await refreshTracking();
        if (Number(state.tracking?.paid || 0) >= Number(state.tracking?.order?.total || 0)) break;
      }
    });
  } catch (err) {
    const box = $('#stripePaymentElement');
    if (box) {
      box.innerHTML = `<div class="empty-state" style="padding:10px 0">
        <div class="empty-icon">⚠️</div>
        <p>${escapeHtml(err.message || 'Pago en línea no disponible')}</p>
      </div>`;
    }
    toast(err.message || 'Pago en línea no disponible', 'error', 5000);
  }
}

/* ============================================================
   DIVIDIR CUENTA
   ============================================================ */
function openSplitBill() {
  const tracking = state.tracking;
  if (!tracking) { toast('Primero haz un pedido', 'info'); return; }
  if (state.paidMenuClosed || isOrderPaid(tracking)) { toast('El pago ya fue confirmado. No se pueden enviar llamados ni pedir la cuenta.', 'info'); return; }
  const total = Number(tracking.order?.total || 0);
  const paid = Number(tracking.paid || 0);
  const remaining = Math.max(round2(total - paid), 0);
  if (remaining <= 0) { toast('La cuenta ya está pagada', 'success'); return; }

  let people = 2;

  const overlay = modal.open({
    title: 'Dividir la cuenta',
    size: 'sm',
    body: `
      <div class="form-group" style="margin-bottom:0">
        <label class="form-label">¿Entre cuántas personas?</label>
        <div class="qty-stepper" style="width:100%;justify-content:space-between">
          <button type="button" id="peopleMinus">−</button>
          <span id="peopleValue">2</span>
          <button type="button" id="peoplePlus">+</button>
        </div>
      </div>
      <div class="split-summary" id="splitSummary"></div>
      <p class="form-hint" style="margin-top:0">El mesero puede cobrar cada parte por separado. También puedes pagar el total en línea.</p>
    `,
    footer: `<button class="btn btn-secondary" data-modal-close>Cerrar</button>
             <button class="btn btn-primary" id="notifySplit">Avisar al mesero</button>`,
  });

  const refresh = () => {
    $('#peopleValue').textContent = people;
    const share = round2(remaining / people);
    $('#splitSummary').innerHTML = Array.from({ length: people }, (_, i) => {
      const amount = i === people - 1 ? round2(remaining - share * (people - 1)) : share;
      return `<div class="split-share"><span>Persona ${i + 1}</span><strong>${money(amount, state.currency)}</strong></div>`;
    }).join('');
  };

  overlay.querySelector('#peopleMinus').addEventListener('click', () => { people = Math.max(2, people - 1); refresh(); });
  overlay.querySelector('#peoplePlus').addEventListener('click', () => { people = Math.min(20, people + 1); refresh(); });
  overlay.querySelector('#notifySplit').addEventListener('click', async () => {
    modal.close();
    if (!hasTable()) { toast('Escanea el QR de tu mesa para avisar al mesero', 'info'); return; }
    try {
      loading(true);
      await store.requestBill(state.slug, state.token);
      await store.callWaiter(state.slug, state.token, `Cuenta dividida entre ${people} personas`);
      toast(`Avisamos al mesero: ${people} cuentas de ${money(round2(remaining / people), state.currency)}`, 'success', 5200);
    } catch (err) {
      toast(err.message || 'No se pudo avisar al mesero', 'error');
    } finally {
      loading(false);
    }
  });

  refresh();
}

/* ============================================================
   INICIO
   ============================================================ */
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state.tracking) return;
  if (isOrderPaid(state.tracking)) scheduleCustomerSaleClose(state.tracking.order?.paidAt);
  refreshTracking().catch(() => {});
});

/* Solo arranca cuando la página realmente es la carta del cliente.
   Así el módulo puede importarse desde pruebas o desde el panel sin errores. */
if ($('#clientApp')) init();
