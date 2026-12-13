import { store } from '../store.js';
import { openCheckout, PAYMENT_METHODS } from '../checkout.js';
import {
  $, $$, escapeHtml, money, pageHeader, toast, loading, confirmDialog, emptyState,
} from '../ui.js';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function cartKey() { return `rp_pos_cart_${store.getRestaurant()?.id || 'demo'}`; }
function tableKey() { return `rp_pos_table_${store.getRestaurant()?.id || 'demo'}`; }

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const [products, categories, tables] = await Promise.all([
      store.getProducts(),
      store.getCategories(),
      store.getTables(),
    ]);

    let cart = [];
    try { cart = JSON.parse(localStorage.getItem(cartKey()) || '[]'); } catch { cart = []; }
    cart = cart.map((item) => {
      const p = products.find((x) => x.id === item.productId);
      return p ? { ...item, name: p.name, price: p.price, imageUrl: p.imageUrl } : item;
    }).filter((item) => products.some((p) => p.id === item.productId));

    let category = 'all';
    let query = '';
    let tipRate = 0;
    let discount = 0;
    let usdRate = store.getUsdRate();
    const canManageRate = ctx.can('owner', 'admin');
    const formatBs = (usd) => `Bs. ${(Number(usd) * usdRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const selectedTable = localStorage.getItem(tableKey()) || '';

    container.innerHTML = `
      ${pageHeader('Punto de venta', 'Crea pedidos para mesa o para llevar', `
        <span class="badge badge-soft" id="posClock" style="font-variant-numeric:tabular-nums">--:--:--</span>
        <button class="btn btn-secondary" id="posClear">Vaciar carrito</button>
      `)}
      <div class="pos-layout">
        <div class="pos-catalog-side">
          <div class="pos-topbar-tools">
            <div class="search-box">
              <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-width="2" fill="none"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
              <input id="posSearch" placeholder="Buscar producto…" autocomplete="off">
            </div>
            <div class="table-selector-pill">
              <span style="color:var(--primary)">🪑</span>
              <label for="posTable" style="font-size:.8rem;color:var(--text-secondary)">Mesa:</label>
              <select id="posTable">
                <option value="">Para llevar / sin mesa</option>
                ${tables.map((t) => `<option value="${t.id}" ${t.id === selectedTable ? 'selected' : ''}>${escapeHtml(t.name)} · ${t.status === 'occupied' ? 'Ocupada' : 'Libre'}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="pos-categories-pills" id="posCategories">
            <button class="category-pill active" data-cat="all">Todos</button>
            ${categories.map((c) => `<button class="category-pill" data-cat="${c.id}">${escapeHtml(c.icon || '')} ${escapeHtml(c.name)}</button>`).join('')}
          </div>
          <div class="pos-products-grid" id="posProducts"></div>
        </div>

        <aside class="pos-cart-panel">
          <div class="pos-cart-header">
            <h3 class="pos-cart-title">Pedido actual</h3>
            <span class="badge badge-soft" id="posCartCount">0 ítems</span>
          </div>
          <div class="pos-cart-items" id="posCartItems"></div>
          <div class="pos-cart-summary">
            <div class="summary-row"><span>Subtotal</span><span id="posSubtotal">${money(0, currency)}</span></div>
            <div class="summary-row"><span>Impuesto (${Number(restaurant?.taxRate || 0)}%)</span><span id="posTax">${money(0, currency)}</span></div>
            ${Number(restaurant?.serviceCharge) ? `<div class="summary-row"><span>Servicio (${Number(restaurant.serviceCharge)}%)</span><span id="posService">${money(0, currency)}</span></div>` : ''}
            <div class="summary-row"><span>Propina</span><span id="posTip">${money(0, currency)}</span></div>
            <div class="summary-row"><span>Descuento</span><span id="posDiscount">-${money(0, currency)}</span></div>
            <div class="summary-row total"><span>Total</span><span id="posTotal">${money(0, currency)}</span></div>
            <div class="summary-row" style="justify-content:flex-end"><span id="posTotalBs" class="text-muted" style="font-size:.8rem">≈ ${formatBs(0)}</span></div>
          </div>
          <div class="pos-cart-actions">
            <div class="pos-cart-fields">
              <div class="form-grid" style="gap:8px">
                <input class="form-input plain" id="posCustomer" placeholder="Cliente (opcional)" style="padding:9px 11px;font-size:.8rem">
                <select class="form-select" id="posTipRate" style="padding:9px 11px;font-size:.8rem">
                  <option value="0">Sin propina</option>
                  <option value="10">Propina 10%</option>
                  <option value="15">Propina 15%</option>
                  <option value="20">Propina 20%</option>
                </select>
              </div>
              <div class="form-grid" style="gap:8px">
                <input class="form-input plain" id="posDiscountInput" type="number" min="0" step="0.01" value="0" placeholder="Descuento" style="padding:9px 11px;font-size:.8rem">
                <input class="form-input plain" id="posNotes" placeholder="Nota para cocina" style="padding:9px 11px;font-size:.8rem">
              </div>
              <div class="form-grid" style="gap:8px">
                <select class="form-select" id="posPayMethod" style="padding:9px 11px;font-size:.8rem">
                  ${PAYMENT_METHODS.map(([v, l]) => `<option value="${v}">Pago: ${l}</option>`).join('')}
                </select>
                ${canManageRate ? `<div style="display:flex;gap:6px">
                  <input class="form-input plain" id="posUsdRate" type="number" min="0" step="0.01" value="${usdRate || ''}" placeholder="Tasa Bs/USD" style="padding:9px 11px;font-size:.8rem">
                  <button class="btn btn-secondary btn-sm" id="posSaveRate" type="button" title="Guardar tasa del dólar">💾</button>
                </div>` : ''}
              </div>
            </div>
            <div class="pos-cart-buttons">
              <button class="btn btn-secondary w-full" id="posCreate">Crear pedido</button>
              ${ctx.can('owner', 'admin', 'cashier') ? '<button class="btn btn-success w-full" id="posCreatePay">Crear y cobrar</button>' : ''}
            </div>
          </div>
        </aside>
      </div>
    `;

    const saveCart = () => localStorage.setItem(cartKey(), JSON.stringify(cart));

    const getTotals = () => {
      const subtotal = round2(cart.reduce((s, i) => s + Number(i.price) * i.quantity, 0));
      const tax = round2(subtotal * Number(restaurant?.taxRate || 0) / 100);
      const service = round2(subtotal * Number(restaurant?.serviceCharge || 0) / 100);
      const tip = round2(subtotal * Number(tipRate) / 100);
      const disc = Math.min(round2(Number(discount) || 0), subtotal + tax + service + tip);
      const total = round2(subtotal + tax + service + tip - disc);
      return { subtotal, tax, service, tip, discount: disc, total };
    };

    const renderProducts = () => {
      const filtered = products.filter((p) => {
        const okCat = category === 'all' || p.categoryId === category;
        const okQuery = !query || p.name.toLowerCase().includes(query) || (p.description || '').toLowerCase().includes(query);
        return okCat && okQuery;
      });
      const grid = $('#posProducts');
      grid.innerHTML = filtered.length ? filtered.map((p) => `
        <div class="pos-product-card" data-name="${escapeHtml(p.name)}">
          <img class="pos-product-img" src="${escapeHtml(p.imageUrl || '/public/img/logo.svg')}" alt="${escapeHtml(p.name)}">
          ${p.modelUrl ? '<span class="product-3d-badge">4D</span>' : ''}
          <div class="pos-product-body">
            <div class="pos-product-name">${escapeHtml(p.name)}</div>
            <div class="pos-product-price">${money(p.price, currency)}</div>
            <button class="pos-product-btn" data-add="${p.id}" ${p.isAvailable === false ? 'disabled' : ''}>${p.isAvailable === false ? 'Agotado' : '+ Agregar'}</button>
          </div>
        </div>`).join('') : emptyState('🔎', 'Sin resultados', 'Prueba con otra categoría o búsqueda.');
    };

    const renderCart = () => {
      const box = $('#posCartItems');
      const totals = getTotals();
      if (!cart.length) {
        box.innerHTML = `<div class="cart-empty-message"><div style="font-size:1.6rem;margin-bottom:6px">🛒</div><p>Agrega productos para comenzar</p></div>`;
      } else {
        box.innerHTML = cart.map((item) => `
          <div class="cart-item-row">
            <div class="cart-item-info">
              <div class="cart-item-name">${escapeHtml(item.name)}</div>
              <div class="cart-item-unit-price">${money(item.price, currency)} c/u</div>
            </div>
            <div class="cart-item-controls">
              <button class="cart-qty-btn" data-dec="${item.productId}">−</button>
              <span class="cart-item-qty">${item.quantity}</span>
              <button class="cart-qty-btn" data-inc="${item.productId}">+</button>
            </div>
            <div class="cart-item-subtotal">${money(item.price * item.quantity, currency)}</div>
            <button class="icon-action-btn" data-remove="${item.productId}" title="Quitar">×</button>
          </div>`).join('');
      }
      $('#posCartCount').textContent = `${cart.reduce((s, i) => s + i.quantity, 0)} ítems`;
      $('#posSubtotal').textContent = money(totals.subtotal, currency);
      $('#posTax').textContent = money(totals.tax, currency);
      if ($('#posService')) $('#posService').textContent = money(totals.service, currency);
      $('#posTip').textContent = money(totals.tip, currency);
      $('#posDiscount').textContent = `-${money(totals.discount, currency)}`;
      $('#posTotal').textContent = money(totals.total, currency);
      const bsEl = $('#posTotalBs');
      if (bsEl) bsEl.textContent = usdRate ? `≈ ${formatBs(totals.total)}` : 'Configura la tasa del dólar';
      saveCart();
    };

    const addProduct = (id) => {
      const p = products.find((x) => x.id === id);
      if (!p || p.isAvailable === false) return;
      const existing = cart.find((i) => i.productId === id);
      if (existing) existing.quantity += 1;
      else cart.push({ productId: p.id, name: p.name, price: p.price, imageUrl: p.imageUrl, quantity: 1 });
      renderCart();
    };

    const createOrder = async (payNow) => {
      if (!cart.length) { toast('Agrega al menos un producto', 'error'); return; }
      const tableId = $('#posTable').value || null;
      loading(true);
      try {
        const totals = getTotals();
        const result = await store.createOrder({
          tableId,
          items: cart.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          customerName: $('#posCustomer').value.trim() || null,
          notes: $('#posNotes').value.trim() || null,
          source: 'pos',
        });
        const orderId = result.orderId || result.order_id;
        if (totals.tip || totals.discount) {
          await store.applyOrderAdjustments(orderId, { tip: totals.tip, discount: totals.discount });
        }
        cart = [];
        saveCart();
        renderCart();
        toast(`Pedido creado${tableId ? ' y mesa ocupada' : ''}`, 'success');
        if (payNow) {
          const order = await store.getOrder(orderId);
          await openCheckout(order, { currency, defaultMethod: $('#posPayMethod')?.value || null, onDone: () => ctx.refresh() });
        }
        ctx.refreshBadges();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        loading(false);
      }
    };

    renderProducts();
    renderCart();

    $('#posSearch').addEventListener('input', (e) => { query = e.target.value.toLowerCase().trim(); renderProducts(); });
    $('#posCategories').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      category = btn.dataset.cat;
      $$('#posCategories .category-pill').forEach((el) => el.classList.toggle('active', el === btn));
      renderProducts();
    });
    $('#posProducts').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add]');
      if (btn) addProduct(btn.dataset.add);
    });
    $('#posCartItems').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-inc]');
      const dec = e.target.closest('[data-dec]');
      const rem = e.target.closest('[data-remove]');
      if (inc) {
        const item = cart.find((i) => i.productId === inc.dataset.inc);
        if (item) item.quantity += 1;
      } else if (dec) {
        const item = cart.find((i) => i.productId === dec.dataset.dec);
        if (item) item.quantity -= 1;
        cart = cart.filter((i) => i.quantity > 0);
      } else if (rem) {
        cart = cart.filter((i) => i.productId !== rem.dataset.remove);
      } else return;
      renderCart();
    });
    $('#posTable').addEventListener('change', (e) => localStorage.setItem(tableKey(), e.target.value));
    $('#posTipRate').addEventListener('change', (e) => { tipRate = Number(e.target.value); renderCart(); });
    $('#posDiscountInput').addEventListener('input', (e) => { discount = Number(e.target.value || 0); renderCart(); });
    $('#posCreate').addEventListener('click', () => createOrder(false));
    $('#posCreatePay')?.addEventListener('click', () => createOrder(true));
    $('#posSaveRate')?.addEventListener('click', async () => {
      const value = Number($('#posUsdRate').value || 0);
      if (!(value > 0)) { toast('Escribe una tasa válida (Bs por dólar)', 'error'); return; }
      try {
        loading(true);
        usdRate = await store.updateUsdRate(value);
        toast(`Tasa actualizada: Bs. ${value} por dólar`, 'success');
        renderCart();
      } catch (err) { toast(err.message, 'error'); }
      finally { loading(false); }
    });
    $('#posClear').addEventListener('click', async () => {
      if (!cart.length) return;
      const ok = await confirmDialog('Vaciar carrito', '¿Quitar todos los productos del pedido?', 'Vaciar', true);
      if (!ok) return;
      cart = []; renderCart();
    });

    const clockEl = $('#posClock');
    const tick = () => { if (clockEl) clockEl.textContent = new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
    tick();
    const clockTimer = setInterval(tick, 1000);
    const unsubRate = store.onChange(({ event }) => {
      if (event !== 'restaurant') return;
      const next = store.getUsdRate();
      if (next !== usdRate) { usdRate = next; const input = $('#posUsdRate'); if (input) input.value = usdRate; renderCart(); }
    });

    return () => { clearInterval(clockTimer); unsubRate?.(); };
  },
};
