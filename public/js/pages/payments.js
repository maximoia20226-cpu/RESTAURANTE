import { store } from '../store.js';
import {
  $, escapeHtml, pageHeader, toast, loading, confirmDialog, money, timeAgo, emptyState,
} from '../ui.js';

export default {
  async render(container, ctx) {
    if (store.isDemo()) {
      container.innerHTML = `${pageHeader('Pagos por verificar', 'Revisa comprobantes de Pago Móvil')}
        ${emptyState('🧾', 'Conecta Supabase para revisar pagos', 'Los comprobantes reales se guardan de forma privada y solo están disponibles para administradores.')}`;
      return () => {};
    }

    const render = async () => {
      const payments = await store.getPendingMobilePayments();
      const currency = store.getRestaurant()?.currency || 'USD';
      const cards = await Promise.all(payments.map(async (payment) => {
        const proofUrl = await store.getMobileProofUrl(payment.proofPath);
        const order = payment.order || {};
        const table = order.table?.name || (order.table?.number ? `Mesa ${order.table.number}` : 'Sin mesa');
        return `<article class="data-table-card mobile-payment-review-card" style="padding:18px;display:grid;grid-template-columns:minmax(180px,280px) 1fr;gap:18px;margin-bottom:14px">
          <a href="${escapeHtml(proofUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir comprobante del pedido ${escapeHtml(order.orderNumber || '')}">
            <img src="${escapeHtml(proofUrl)}" alt="Comprobante del Pago Móvil" style="width:100%;max-height:260px;object-fit:contain;background:#111827;border-radius:10px">
          </a>
          <div>
            <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
              <div><h3 style="color:#fff">Pedido #${escapeHtml(order.orderNumber || '—')} · ${escapeHtml(table)}</h3>
                <p class="text-muted">${escapeHtml(order.customerName || 'Cliente')} · ${timeAgo(payment.createdAt)}</p></div>
              <span class="badge badge-orange">Pendiente</span>
            </div>
            <div class="settings-row"><span class="label">Monto</span><strong>${money(payment.amount, currency)}</strong></div>
            <div class="settings-row"><span class="label">Referencia</span><span class="value">${escapeHtml(payment.transferReference || 'No indicada')}</span></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
              <button class="btn btn-success" data-approve="${payment.id}">Aprobar pago</button>
              <button class="btn btn-danger" data-reject="${payment.id}">Rechazar comprobante</button>
            </div>
          </div>
        </article>`;
      }));

      container.innerHTML = `${pageHeader('Pagos por verificar', 'Verifica el comprobante antes de confirmar el pago', `
          <button class="btn btn-secondary" id="refreshPayments">↻ Actualizar</button>
        `)}
        <div class="tables-summary"><div class="summary-chip"><span>Pendientes</span><strong style="color:var(--color-orange)">${payments.length}</strong></div></div>
        ${cards.length ? cards.join('') : emptyState('✅', 'No hay pagos pendientes', 'Cuando un cliente envíe un comprobante, aparecerá aquí para su revisión.')}`;
      $('#refreshPayments').addEventListener('click', () => ctx.refresh());
    };

    await render();
    container.onclick = async (event) => {
      const approve = event.target.closest('[data-approve]');
      const reject = event.target.closest('[data-reject]');
      const button = approve || reject;
      if (!button) return;
      const approved = Boolean(approve);
      const confirmed = await confirmDialog(
        approved ? 'Aprobar Pago Móvil' : 'Rechazar comprobante',
        approved
          ? 'Confirma que el dinero fue recibido antes de aprobar. Esto marcará el pago como completado.'
          : 'El comprobante será rechazado y el cliente podrá enviar otro.',
        approved ? 'Aprobar pago' : 'Rechazar',
        !approved,
      );
      if (!confirmed) return;
      try {
        loading(true);
        await store.reviewMobilePayment(button.dataset[approved ? 'approve' : 'reject'], approved);
        toast(approved ? 'Pago aprobado y registrado' : 'Comprobante rechazado', 'success');
      } catch (error) {
        toast(error.message || 'No se pudo revisar el comprobante', 'error');
      } finally {
        loading(false);
      }
    };

    return () => { container.onclick = null; };
  },
};
