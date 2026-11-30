import { store } from '../store.js';
import {
  $, escapeHtml, money, pageHeader, toast, loading, modal, formatDate,
  emptyState, statusLabel, statusClass, confirmDialog,
} from '../ui.js';

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const purchases = await store.getPurchases();

    const renderTable = () => {
      const body = $('#purchasesBody');
      body.innerHTML = purchases.length ? purchases.map((p) => `
        <tr>
          <td>${formatDate(p.date)}</td>
          <td style="font-weight:600;color:#fff">${escapeHtml(p.supplier)}</td>
          <td>${money(p.total, currency)}</td>
          <td><span class="badge ${statusClass(p.status)}">${statusLabel(p.status)}</span></td>
          <td>${escapeHtml(p.notes || '—')}</td>
          <td style="text-align:right">
            ${p.status === 'pending' ? `<button class="btn btn-success btn-sm" data-receive="${p.id}">Recibida</button>
              <button class="btn btn-danger btn-sm" data-cancel="${p.id}">Cancelar</button>` : ''}
          </td>
        </tr>`).join('') : `<tr><td colspan="6">${emptyState('🧾', 'Sin compras registradas', 'Registra tu primera orden de compra.')}</td></tr>`;
    };

    const openNew = () => {
      modal.open({
        title: 'Nueva orden de compra',
        size: 'sm',
        body: `<form id="purchaseForm" class="form-grid">
          <div class="form-group full" style="margin:0"><label class="form-label">Proveedor *</label><input class="form-input plain" name="supplier" required placeholder="Distribuidora…"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Total *</label><input class="form-input plain" name="total" type="number" min="0" step="0.01" required></div>
          <div class="form-group" style="margin:0"><label class="form-label">Fecha</label><input class="form-input plain" name="date" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Estado</label><select class="form-select" name="status"><option value="pending">Pendiente</option><option value="received">Recibida</option></select></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Notas</label><textarea class="form-textarea" name="notes"></textarea></div>
        </form>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="savePurchase">Crear compra</button>`,
      });
      $('#savePurchase').addEventListener('click', async () => {
        const form = $('#purchaseForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        try {
          loading(true);
          await store.createPurchase(data);
          modal.close(); toast('Compra registrada', 'success'); ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    };

    const total = purchases.reduce((s, p) => s + Number(p.total || 0), 0);
    const pending = purchases.filter((p) => p.status === 'pending');
    const received = purchases.filter((p) => p.status === 'received');

    container.innerHTML = `
      ${pageHeader('Órdenes de compra', 'Proveedores, costos y recepción de mercadería', `
        <button class="btn btn-primary" id="newPurchaseBtn">+ Nueva compra</button>
      `)}
      <div class="tables-summary">
        <div class="summary-chip"><span>Compras</span><strong>${purchases.length}</strong></div>
        <div class="summary-chip"><span>Pendientes</span><strong style="color:var(--color-orange)">${pending.length}</strong></div>
        <div class="summary-chip"><span>Recibidas</span><strong style="color:var(--color-green)">${received.length}</strong></div>
        <div class="summary-chip"><span>Total comprado</span><strong>${money(total, currency)}</strong></div>
      </div>
      <div class="data-table-card table-responsive">
        <table class="data-table">
          <thead><tr><th>Fecha</th><th>Proveedor</th><th>Total</th><th>Estado</th><th>Notas</th><th style="text-align:right">Acciones</th></tr></thead>
          <tbody id="purchasesBody"></tbody>
        </table>
      </div>
    `;

    renderTable();
    $('#newPurchaseBtn').addEventListener('click', openNew);

    container.onclick = async (e) => {
      const receive = e.target.closest('[data-receive]');
      const cancel = e.target.closest('[data-cancel]');
      if (receive) {
        try { loading(true); await store.updatePurchaseStatus(receive.dataset.receive, 'received'); toast('Compra recibida', 'success'); ctx.refresh(); }
        catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      } else if (cancel) {
        const ok = await confirmDialog('Cancelar compra', '¿Marcar esta compra como cancelada?', 'Cancelar compra', true);
        if (!ok) return;
        try { loading(true); await store.updatePurchaseStatus(cancel.dataset.cancel, 'cancelled'); toast('Compra cancelada', 'success'); ctx.refresh(); }
        catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      }
    };

    return () => {};
  },
};
