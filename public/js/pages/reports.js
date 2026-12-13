import { store } from '../store.js';
import {
  $, escapeHtml, money, pageHeader, downloadCsv, formatDate, toast,
  statusLabel, statusClass, emptyState, number, planUpsell,
} from '../ui.js';

function startOfDay(d = new Date()) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function keyOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

function periodStart(period) {
  const now = new Date();
  if (period === 'today') return startOfDay(now);
  if (period === '7dias') { const d = startOfDay(now); d.setDate(d.getDate() - 6); return d; }
  if (period === '30dias') { const d = startOfDay(now); d.setDate(d.getDate() - 29); return d; }
  if (period === 'mes') return new Date(now.getFullYear(), now.getMonth(), 1);
  return new Date(now.getFullYear(), 0, 1);
}

function buildBuckets(period) {
  const buckets = [];
  if (period === 'ano') {
    for (let m = 0; m < 12; m++) {
      const d = new Date(new Date().getFullYear(), m, 1);
      buckets.push({ key: `${d.getFullYear()}-${String(m + 1).padStart(2, '0')}`, label: d.toLocaleDateString('es-ES', { month: 'short' }), value: 0 });
    }
  } else {
    const days = period === 'today' ? 1 : period === '7dias' ? 7 : period === '30dias' ? 30 : new Date().getDate();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      buckets.push({ key: keyOf(d), label: d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }), value: 0 });
    }
  }
  return buckets;
}

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const caps = await store.getCapabilities().catch(() => ({ features: [] }));
    if (!(caps.features || []).includes('reports')) {
      container.innerHTML = `
        ${pageHeader('Reportes y estadísticas', 'Ventas reales calculadas desde los pedidos')}
        ${planUpsell('Reportes disponibles en Pro', 'Consulta ventas, ticket promedio, productos más vendidos y exporta CSV con el plan Pro.', 'Pro')}
      `;
      return;
    }
    // Lista acotada solo para la tabla y el CSV; los totales los calcula la base.
    const allOrders = await store.getOrders({ limit: 300 });
    const products = await store.getProducts();
    let period = '7dias';

    const localSummary = (from) => {
      const orders = allOrders.filter((o) => new Date(o.createdAt) >= from && o.status !== 'cancelled');
      const paid = orders.filter((o) => o.paymentStatus === 'paid' || o.status === 'completed');
      const sales = paid.reduce((s, o) => s + Number(o.total || 0), 0);
      const productStats = {};
      for (const o of orders) {
        for (const i of o.items || []) {
          const key = i.productId || i.productName;
          if (!key) continue;
          if (!productStats[key]) productStats[key] = { name: i.productName, qty: 0, total: 0, cost: 0 };
          productStats[key].qty += Number(i.quantity || 0);
          productStats[key].total += Number(i.quantity || 0) * Number(i.unitPrice || 0);
          const prod = products.find((p) => p.id === i.productId);
          productStats[key].cost += Number(i.quantity || 0) * Number(prod?.cost || 0);
        }
      }
      const methods = {};
      for (const o of paid) methods[o.paymentMethod || 'cash'] = (methods[o.paymentMethod || 'cash'] || 0) + Number(o.total || 0);
      return {
        orders: orders.length,
        paid: paid.length,
        sales,
        gross: orders.reduce((s, o) => s + Number(o.total || 0), 0),
        itemsSold: orders.reduce((s, o) => s + (o.items || []).reduce((x, i) => x + Number(i.quantity || 0), 0), 0),
        cost: Object.values(productStats).reduce((s, p) => s + p.cost, 0),
        avg: paid.length ? sales / paid.length : 0,
        paidPct: orders.length ? Math.round(paid.length / orders.length * 100) : 0,
        series: [],
        methods,
        top: Object.values(productStats).sort((a, b) => b.total - a.total).slice(0, 7),
      };
    };

    const summaryFor = async (from) => {
      try {
        const summary = await store.getSalesSummary(from);
        return summary;
      } catch {
        return localSummary(from);
      }
    };

    const render = async () => {
      const from = periodStart(period);
      const s = await summaryFor(from);
      const orders = allOrders.filter((o) => new Date(o.createdAt) >= from && o.status !== 'cancelled');

      const buckets = buildBuckets(period);
      if (Array.isArray(s.series) && s.series.length) {
        const byKey = {};
        for (const row of s.series) {
          const key = period === 'ano' ? row.month : row.day;
          byKey[key] = (byKey[key] || 0) + Number(row.total || 0);
        }
        buckets.forEach((b) => { b.value = byKey[b.key] || 0; });
      } else {
        for (const o of orders) {
          const d = new Date(o.createdAt);
          const key = period === 'ano' ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : keyOf(d);
          const b = buckets.find((x) => x.key === key);
          if (b) b.value += Number(o.total || 0);
        }
      }

      const top = Array.isArray(s.top) ? s.top : [];
      const estimatedCost = Number(s.cost || 0);
      const margin = Number(s.sales || 0) - estimatedCost;
      const methods = s.methods || {};
      const methodLabels = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', qr: 'QR', online: 'En línea' };

      container.innerHTML = `
        ${pageHeader('Reportes y estadísticas', 'Ventas reales calculadas desde los pedidos', `
          <button class="btn btn-secondary" id="exportCsv">⬇ Exportar CSV</button>
        `)}
        <div class="period-filters">
          ${[['today','Hoy'],['7dias','7 días'],['30dias','30 días'],['mes','Este mes'],['ano','Este año']].map(([v,l]) => `<button class="period-btn ${period === v ? 'active' : ''}" data-period="${v}">${l}</button>`).join('')}
        </div>

        <div class="report-kpis">
          <div class="metric-card"><div class="metric-title">Ventas cobradas</div><div class="metric-value">${money(s.sales, currency)}</div><div class="text-muted" style="font-size:.76rem">${s.paid} ${s.paid === 1 ? 'pedido pagado' : 'pedidos pagados'}</div></div>
          <div class="metric-card"><div class="metric-title">Pedidos</div><div class="metric-value">${s.orders}</div><div class="text-muted" style="font-size:.76rem">${s.itemsSold} ítems vendidos</div></div>
          <div class="metric-card"><div class="metric-title">Ticket promedio</div><div class="metric-value">${money(s.avg, currency)}</div><div class="text-muted" style="font-size:.76rem">${s.paidPct}% de pedidos cobrados</div></div>
          <div class="metric-card"><div class="metric-title">Margen estimado</div><div class="metric-value">${money(margin, currency)}</div><div class="text-muted" style="font-size:.76rem">Costo estimado ${money(estimatedCost, currency)}</div></div>
        </div>

        <div class="report-grid">
          <div class="chart-card">
            <div class="chart-header"><h3 class="chart-title">Evolución de ventas</h3><span class="badge badge-soft">${money(s.gross, currency)} facturado</span></div>
            <div class="chart-container" id="reportAreaChart"></div>
          </div>
          <div class="chart-card">
            <div class="chart-header"><h3 class="chart-title">Métodos de pago</h3></div>
            <div class="chart-container" id="reportDonutChart" style="height:220px"></div>
            <div class="donut-legend">
              ${Object.keys(methods).length ? Object.entries(methods).map(([m, v]) => `<div class="donut-legend-item"><span class="legend-label">${methodLabels[m] || m}</span><span class="legend-val">${money(v, currency)}</span></div>`).join('') : '<p class="text-muted" style="font-size:.8rem">Sin pagos en el período.</p>'}
            </div>
          </div>
        </div>

        <div class="report-grid mt-2">
          <div class="chart-card">
            <div class="chart-header"><h3 class="chart-title">Productos más vendidos</h3></div>
            <div class="chart-container" id="reportBarChart" style="height:250px"></div>
          </div>
          <div class="dashboard-panel">
            <div class="panel-head"><h3 class="panel-title">Ranking por ingreso</h3></div>
            ${top.length ? `<div class="top-list">${top.map((p, i) => `<div class="top-list-row">
              <div class="top-list-rank">${i + 1}</div>
              <div class="top-list-info"><strong>${escapeHtml(p.name)}</strong><span>${p.qty} vendidos · margen ${money(p.total - p.cost, currency)}</span></div>
              <div class="top-list-value">${money(p.total, currency)}</div>
            </div>`).join('')}</div>` : emptyState('📊', 'Sin ventas en el período', 'Prueba con otro rango de fechas.')}
          </div>
        </div>

        <div class="data-table-card table-responsive mt-2">
          <div style="padding:16px 20px;border-bottom:1px solid var(--border-subtle)"><h3 style="color:#fff;font-size:1rem">Pedidos del período</h3></div>
          <table class="data-table">
            <thead><tr><th>#</th><th>Fecha</th><th>Mesa</th><th>Cliente</th><th>Ítems</th><th>Total</th><th>Pago</th><th>Estado</th></tr></thead>
            <tbody>
              ${orders.length ? orders.slice(0, 80).map((o) => `<tr>
                <td>#${o.orderNumber}</td>
                <td>${formatDate(o.createdAt, true)}</td>
                <td>${escapeHtml(o.table?.name || 'Para llevar')}</td>
                <td>${escapeHtml(o.customerName || '—')}</td>
                <td>${(o.items || []).reduce((s, i) => s + i.quantity, 0)}</td>
                <td style="font-weight:700;color:#fff">${money(o.total, currency)}</td>
                <td><span class="badge ${statusClass(o.paymentStatus)}">${statusLabel(o.paymentStatus)}</span></td>
                <td><span class="badge ${statusClass(o.status)}">${statusLabel(o.status)}</span></td>
              </tr>`).join('') : `<tr><td colspan="8">${emptyState('🧾', 'Sin pedidos', 'No hay pedidos en el período seleccionado.')}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;

      if (window.Charts) {
        window.Charts.renderAreaChart('reportAreaChart', buckets.length > 1 ? buckets : [...buckets, { ...buckets[0], label: '', value: 0 }]);
        window.Charts.renderDonutChart('reportDonutChart', Object.keys(methods).length
          ? Object.entries(methods).map(([m, v], i) => ({ label: methodLabels[m] || m, value: v, color: ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899'][i % 5] }))
          : [{ label: 'Sin pagos', value: 1, color: '#334155' }]);
        window.Charts.renderBarChart('reportBarChart', top.length ? top.map((p) => ({ label: p.name.slice(0, 10), value: p.total })) : [{ label: 'Sin datos', value: 0 }]);
      }

      $('#exportCsv')?.addEventListener('click', () => {
        if (!orders.length) { toast('No hay pedidos para exportar', 'error'); return; }
        downloadCsv(`reporte-${period}-${new Date().toISOString().slice(0, 10)}.csv`, orders.map((o) => ({
          pedido: o.orderNumber, fecha: formatDate(o.createdAt, true), mesa: o.table?.name || 'Para llevar',
          cliente: o.customerName || '', items: (o.items || []).reduce((s, i) => s + i.quantity, 0),
          subtotal: o.subtotal, impuesto: o.tax, propina: o.tip, descuento: o.discount, total: o.total,
          pago: o.paymentStatus, estado: o.status, metodo: o.paymentMethod || '',
        })));
        toast('CSV descargado', 'success');
      });
    };

    await render();

    container.onclick = async (e) => {
      const btn = e.target.closest('[data-period]');
      if (!btn) return;
      period = btn.dataset.period;
      await render();
    };

    return () => {};
  },
};
