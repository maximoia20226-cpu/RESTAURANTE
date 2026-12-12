import { store } from '../store.js';
import {
  $, $$, escapeHtml, money, formatDate, timeAgo, pageHeader, statusLabel,
  statusClass, stars, emptyState, toast, elapsed,
} from '../ui.js';

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const [orders, tables, calls, reviews, inventory, products] = await Promise.all([
      store.getOrders({ limit: 400 }),
      store.getTables(),
      store.getWaiterCalls(),
      store.getReviews(),
      store.getInventory(),
      store.getProducts(),
    ]);

    const today = startOfToday();
    const todayOrders = orders.filter((o) => new Date(o.createdAt) >= today && o.status !== 'cancelled');
    const paidToday = todayOrders.filter((o) => o.paymentStatus === 'paid' || o.status === 'completed');
    const salesToday = paidToday.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const activeOrders = orders.filter((o) => !['completed', 'cancelled'].includes(o.status));
    const occupied = tables.filter((t) => t.status === 'occupied').length;
    const pendingCalls = calls.filter((c) => c.status === 'pending');
    const lowStock = inventory.filter((i) => i.status === 'low' || i.status === 'out');
    const avgRating = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
    const avgTicket = paidToday.length ? salesToday / paidToday.length : 0;

    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      days.push({ key: dayKey(d), label: d.toLocaleDateString('es-ES', { weekday: 'short' }), value: 0 });
    }
    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      const hit = days.find((d) => d.key === dayKey(o.createdAt));
      if (hit) hit.value += Number(o.total || 0);
    }

    const methodTotals = {};
    for (const o of paidToday) {
      const method = o.paymentMethod || 'cash';
      methodTotals[method] = (methodTotals[method] || 0) + Number(o.total || 0);
    }
    const colors = { cash: '#10b981', card: '#3b82f6', transfer: '#8b5cf6', qr: '#f59e0b', online: '#ec4899' };
    const methodLabels = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', qr: 'QR', online: 'En línea' };
    let segments = Object.entries(methodTotals).map(([method, value]) => ({ label: methodLabels[method] || method, value, color: colors[method] || '#64748b' }));
    if (!segments.length) segments = [{ label: 'Sin ventas cobradas', value: 1, color: '#334155' }];

    const productCounts = {};
    for (const o of orders) {
      for (const item of o.items || []) {
        const key = item.productName || item.productId;
        if (!key) continue;
        productCounts[key] = productCounts[key] || { name: item.productName, quantity: 0, total: 0 };
        productCounts[key].quantity += Number(item.quantity || 0);
        productCounts[key].total += Number(item.quantity || 0) * Number(item.unitPrice || 0);
      }
    }
    const topProducts = Object.values(productCounts).sort((a, b) => b.quantity - a.quantity).slice(0, 5);

    container.innerHTML = `
      ${pageHeader(
        'Resumen general',
        `${new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })} · ${restaurant?.name || ''}`,
        `<button class="btn btn-secondary" id="dashRefresh">↻ Actualizar</button>
         <button class="btn btn-primary" id="newOrderBtn">+ Nuevo pedido</button>`
      )}

      <div class="metrics-grid">
        <div class="metric-card">
          <div class="metric-title">Ventas de hoy</div>
          <div class="metric-value-row"><div class="metric-value">${money(salesToday, currency)}</div><div class="metric-badge">${paidToday.length} cobrados</div></div>
          <div class="text-muted" style="font-size:.76rem">${todayOrders.length} ${todayOrders.length === 1 ? 'pedido creado' : 'pedidos creados'} hoy</div>
        </div>
        <div class="metric-card">
          <div class="metric-title">Pedidos activos</div>
          <div class="metric-value-row"><div class="metric-value">${activeOrders.length}</div><div class="metric-badge" style="color:var(--color-orange);background:var(--color-orange-bg)">${activeOrders.filter((o) => o.kitchenStatus === 'ready' || o.status === 'ready').length} listos</div></div>
          <div class="text-muted" style="font-size:.76rem">${activeOrders.filter((o) => o.kitchenStatus === 'preparing' || o.status === 'preparing').length} en cocina</div>
        </div>
        <div class="metric-card">
          <div class="metric-title">Mesas ocupadas</div>
          <div class="metric-value-row"><div class="metric-value">${occupied}/${tables.length}</div><div class="metric-badge">${tables.length ? Math.round(occupied / tables.length * 100) : 0}%</div></div>
          <div class="text-muted" style="font-size:.76rem">${tables.filter((t) => t.status === 'available').length} disponibles</div>
        </div>
        <div class="metric-card">
          <div class="metric-title">Ticket promedio</div>
          <div class="metric-value-row"><div class="metric-value">${money(avgTicket, currency)}</div><div class="metric-badge">${avgRating ? `★ ${avgRating.toFixed(1)}` : 'Sin reseñas'}</div></div>
          <div class="text-muted" style="font-size:.76rem">${reviews.length} ${reviews.length === 1 ? 'reseña acumulada' : 'reseñas acumuladas'}</div>
        </div>
      </div>

      <div class="charts-grid">
        <div class="chart-card">
          <div class="chart-header"><h3 class="chart-title">Ventas de los últimos 7 días</h3><span class="badge badge-soft">${money(days.reduce((s, d) => s + d.value, 0), currency)}</span></div>
          <div class="chart-container" id="dashAreaChart"></div>
        </div>
        <div class="chart-card">
          <div class="chart-header"><h3 class="chart-title">Métodos de pago</h3></div>
          <div class="chart-container" id="dashDonutChart" style="height:200px"></div>
          <div class="donut-legend">
            ${segments.map((s) => `<div class="donut-legend-item"><span class="legend-label"><span class="legend-color-dot" style="background:${s.color}"></span>${escapeHtml(s.label)}</span><span class="legend-val">${money(s.value, currency)}</span></div>`).join('')}
          </div>
        </div>
      </div>

      <div class="dashboard-grid">
        <div class="dashboard-panel">
          <div class="panel-head"><h3 class="panel-title">Pedidos en vivo</h3><a href="#tables" class="panel-link">Ver mesas →</a></div>
          ${activeOrders.length ? activeOrders.slice(0, 7).map((o) => `
            <div class="live-order-row">
              <div class="live-order-table">${escapeHtml(o.table?.number || '—')}</div>
              <div class="live-order-info">
                <strong>#${o.orderNumber} · ${escapeHtml(o.table?.name || 'Sin mesa')}</strong>
                <span>${escapeHtml(o.customerName || 'Cliente')} · ${(o.items || []).length} ítems · ${timeAgo(o.createdAt)}</span>
              </div>
              <span class="badge ${statusClass(o.status)}">${statusLabel(o.status)}</span>
              <div class="live-order-total">${money(o.total, currency)}</div>
            </div>`).join('') : emptyState('🍽️', 'Sin pedidos activos', 'Los pedidos nuevos aparecerán aquí en tiempo real.')}
        </div>

        <div class="dashboard-panel">
          <div class="panel-head"><h3 class="panel-title">Acciones rápidas</h3></div>
          <div class="quick-actions">
            <a class="quick-action" href="#pos"><span>🧾</span><span>Nuevo pedido</span></a>
            <a class="quick-action" href="#tables"><span>🪑</span><span>Ver mesas</span></a>
            <a class="quick-action" href="#kitchen"><span>👨‍🍳</span><span>Cocina</span></a>
            <a class="quick-action" href="#reports"><span>📈</span><span>Reportes</span></a>
          </div>
          <div class="panel-head" style="margin-top:20px"><h3 class="panel-title">Llamados pendientes</h3><a href="#calls" class="panel-link">${pendingCalls.length} pendientes</a></div>
          <div class="mini-list">
            ${pendingCalls.length ? pendingCalls.slice(0, 4).map((c) => `
              <div class="mini-list-row">
                <span class="left"><span style="color:var(--color-orange)">🔔</span>${escapeHtml(c.table?.name || 'Mesa')} · ${escapeHtml(c.reason)}</span>
                <span class="badge badge-orange">${timeAgo(c.createdAt)}</span>
              </div>`).join('') : `<p class="text-muted" style="font-size:.82rem">Sin llamados pendientes.</p>`}
          </div>
        </div>
      </div>

      <div class="dashboard-grid two">
        <div class="dashboard-panel">
          <div class="panel-head"><h3 class="panel-title">Productos más vendidos</h3><a href="#reports" class="panel-link">Reportes →</a></div>
          ${topProducts.length ? `<div class="top-list">${topProducts.map((p, i) => `
            <div class="top-list-row">
              <div class="top-list-rank">${i + 1}</div>
              <div class="top-list-info"><strong>${escapeHtml(p.name)}</strong><span>${p.quantity} vendidos</span></div>
              <div class="top-list-value">${money(p.total, currency)}</div>
            </div>`).join('')}</div>` : emptyState('📊', 'Aún no hay ventas', 'Cuando se registren pedidos verás el ranking.')}
        </div>

        <div class="dashboard-panel">
          <div class="panel-head"><h3 class="panel-title">Stock bajo</h3><a href="#inventory" class="panel-link">Inventario →</a></div>
          ${lowStock.length ? `<div class="mini-list">${lowStock.slice(0, 5).map((i) => `
            <div class="mini-list-row">
              <span class="left">📦 ${escapeHtml(i.name)}</span>
              <span class="badge ${i.status === 'out' ? 'badge-red' : 'badge-orange'}">${i.stock} ${escapeHtml(i.unit)}</span>
            </div>`).join('')}</div>` : emptyState('📦', 'Inventario saludable', 'No hay ingredientes por debajo del mínimo.')}
          <div class="panel-head" style="margin-top:20px"><h3 class="panel-title">Últimas reseñas</h3><a href="#reviews" class="panel-link">Todas →</a></div>
          ${reviews.length ? reviews.slice(0, 3).map((r) => `
            <div class="mini-list-row" style="align-items:flex-start">
              <span class="left" style="display:block">${stars(r.rating, '.85rem')}<br><span style="font-size:.75rem">${escapeHtml(r.comment || 'Sin comentario')}</span></span>
              <span class="text-muted" style="font-size:.7rem;white-space:nowrap">${timeAgo(r.createdAt)}</span>
            </div>`).join('') : `<p class="text-muted" style="font-size:.82rem">Todavía no hay reseñas.</p>`}
        </div>
      </div>
    `;

    if (window.Charts) {
      window.Charts.renderAreaChart('dashAreaChart', days);
      window.Charts.renderDonutChart('dashDonutChart', segments);
    }

    $('#dashRefresh').addEventListener('click', () => ctx.refresh());
    $('#newOrderBtn').addEventListener('click', () => ctx.navigate('pos'));

    const timer = setInterval(() => {
      $$('.live-order-info span').forEach((el) => {
        if (el.dataset.createdAt) el.textContent = timeAgo(el.dataset.createdAt);
      });
    }, 60000);
    return () => clearInterval(timer);
  },
};
