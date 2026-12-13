import { store } from './store.js';
import { $, money, escapeHtml, modal, toast, loading } from './ui.js';

const METHODS = [
  ['cash', 'Efectivo'],
  ['card', 'Tarjeta'],
  ['transfer', 'Transferencia'],
  ['qr', 'QR / billetera'],
  ['online', 'Pago en línea'],
];
export const PAYMENT_METHODS = METHODS;

export async function openCheckout(order, { onDone = null, currency = null, defaultMethod = null } = {}) {
  const curr = currency || store.getRestaurant()?.currency || 'USD';
  const caps = await store.getCapabilities().catch(() => ({ features: [] }));
  const canSplit = (caps.features || []).includes('split_payments');
  let payments = [];
  try { payments = await store.getPayments(order.id); } catch { payments = order.payments || []; }
  let busy = false;

  const getPaid = () => payments.filter((p) => p.status === 'completed').reduce((s, p) => s + Number(p.amount || 0), 0);
  const getRemaining = () => Math.max(Number(order.total || 0) - getPaid(), 0);

  const render = () => {
    const paid = getPaid();
    const remaining = getRemaining();
    const pct = order.total > 0 ? Math.min(100, Math.round(paid / order.total * 100)) : 0;
    const complete = remaining <= 0.009;

    const body = `
      <div class="checkout-summary">
        <div>
          <span class="text-muted">Pedido</span>
          <strong>#${order.orderNumber} · ${escapeHtml(order.table?.name || 'Para llevar')}</strong>
        </div>
        <div style="text-align:right">
          <span class="text-muted">Total</span>
          <strong style="font-size:1.35rem">${money(order.total, curr)}</strong>
        </div>
      </div>
      <div class="payment-progress"><div style="width:${pct}%"></div></div>
      <div class="payment-stats">
        <span>Pagado: <b>${money(paid, curr)}</b></span>
        <span>Pendiente: <b style="color:${remaining > 0 ? 'var(--color-orange)' : 'var(--color-green)'}">${money(remaining, curr)}</b></span>
      </div>

      ${payments.length ? `<div class="payment-list">
        ${payments.map((p) => `<div class="payment-row">
          <span>${escapeHtml(p.splitLabel || METHODS.find(([m]) => m === p.method)?.[1] || p.method)}</span>
          <span class="badge ${p.status === 'completed' ? 'badge-green' : 'badge-orange'}">${money(p.amount, curr)}</span>
        </div>`).join('')}
      </div>` : ''}

      ${complete ? `<div class="checkout-success">
        <div style="font-size:2rem">✅</div>
        <h3>Pedido pagado</h3>
        <p>La mesa se liberará automáticamente si no quedan otros pedidos abiertos.</p>
      </div>` : `
        <form id="paymentForm" class="payment-form">
          <div class="form-grid">
            <div class="form-group" style="margin:0">
              <label class="form-label">Monto a cobrar</label>
              <input class="form-input plain" id="payAmount" type="number" min="0.01" step="0.01" value="${remaining.toFixed(2)}" ${canSplit ? 'required' : 'readonly'}>
            </div>
            <div class="form-group" style="margin:0">
              <label class="form-label">Método</label>
              <select class="form-select" id="payMethod">${METHODS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
            </div>
          </div>
          ${canSplit ? `
          <div class="form-group" style="margin:12px 0 0">
            <label class="form-label">Etiqueta del pago (opcional)</label>
            <input class="form-input plain" id="payLabel" placeholder="Ej. Persona 1, mitad de la cuenta…">
          </div>
          <div class="quick-pay-row">
            <button type="button" class="btn btn-secondary btn-sm" data-amount="${remaining.toFixed(2)}">Saldo completo</button>
            <button type="button" class="btn btn-secondary btn-sm" data-amount="${(remaining / 2).toFixed(2)}">Mitad</button>
            <button type="button" class="btn btn-secondary btn-sm" data-amount="${(remaining / 3).toFixed(2)}">Un tercio</button>
          </div>` : `
          <div class="form-hint" style="margin-top:10px">Se cobra el saldo completo. Los pagos divididos están disponibles en el plan Pro.</div>`}
        </form>
      `}
    `;

    const footer = complete
      ? `<button class="btn btn-secondary" data-modal-close>Cerrar</button>
         <button class="btn btn-primary" id="printReceipt">Imprimir recibo</button>`
      : `<button class="btn btn-secondary" data-modal-close>Dejar pendiente</button>
         <button class="btn btn-success" id="paySubmit">Registrar pago</button>`;

    const overlay = modal.open({
      title: complete ? 'Pago completado' : 'Cobrar pedido',
      size: 'sm',
      body,
      footer,
    });

    overlay.querySelectorAll('[data-amount]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = $('#payAmount');
        if (input) input.value = btn.dataset.amount;
      });
    });
    if (defaultMethod) {
      const sel = overlay.querySelector('#payMethod');
      if (sel) sel.value = defaultMethod;
    }

    const submit = async () => {
      if (busy) return;
      const amount = canSplit ? Number($('#payAmount')?.value || 0) : getRemaining();
      const method = $('#payMethod')?.value || 'cash';
      const label = canSplit ? ($('#payLabel')?.value?.trim() || null) : null;
      if (!amount || amount <= 0) { toast('Escribe un monto válido', 'error'); return; }
      if (amount > getRemaining() + 0.009) { toast('El monto supera el saldo pendiente', 'error'); return; }
      busy = true;
      loading(true);
      try {
        const result = await store.addPayment(order.id, amount, method, label);
        payments.push({ amount, method, status: 'completed', splitLabel: label });
        toast(result.status === 'paid' ? 'Pedido pagado por completo' : 'Pago parcial registrado', 'success');
        if (result.status === 'paid' && onDone) onDone();
        render();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
        loading(false);
      }
    };

    $('#paySubmit')?.addEventListener('click', submit);
    $('#paymentForm')?.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    $('#printReceipt')?.addEventListener('click', () => {
      printReceipt(order, payments, curr);
    });
  };

  render();
}

export function printReceipt(order, payments, currency = 'USD') {
  const win = window.open('', '_blank', 'width=420,height=640');
  if (!win) { toast('Permite las ventanas emergentes para imprimir', 'error'); return; }
  const rows = (order.items || []).map((i) => `<tr><td>${i.quantity}× ${escapeHtml(i.productName)}</td><td style="text-align:right">${money(i.unitPrice * i.quantity, currency)}</td></tr>`).join('');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Recibo #${order.orderNumber}</title>
    <style>body{font-family:monospace;padding:18px;max-width:360px;margin:auto}h2,h3{text-align:center;margin:4px 0}table{width:100%;border-collapse:collapse;font-size:12px}td{padding:3px 0}hr{border:0;border-top:1px dashed #999;margin:10px 0}.total{font-size:16px;font-weight:bold}.muted{color:#666;text-align:center;font-size:11px}</style>
    </head><body>
      <h2>${escapeHtml(store.getRestaurant()?.name || 'Restaurant Pro')}</h2>
      <p class="muted">${escapeHtml(store.getRestaurant()?.address || '')}</p>
      <hr>
      <p>Pedido #${order.orderNumber}<br>${new Date(order.createdAt).toLocaleString('es-ES')}<br>${escapeHtml(order.table?.name || 'Para llevar')}</p>
      <hr>
      <table>${rows}</table>
      <hr>
      <table>
        <tr><td>Subtotal</td><td style="text-align:right">${money(order.subtotal, currency)}</td></tr>
        <tr><td>Impuesto</td><td style="text-align:right">${money(order.tax, currency)}</td></tr>
        ${Number(order.serviceCharge) ? `<tr><td>Servicio</td><td style="text-align:right">${money(order.serviceCharge, currency)}</td></tr>` : ''}
        ${Number(order.tip) ? `<tr><td>Propina</td><td style="text-align:right">${money(order.tip, currency)}</td></tr>` : ''}
        ${Number(order.discount) ? `<tr><td>Descuento</td><td style="text-align:right">-${money(order.discount, currency)}</td></tr>` : ''}
        <tr class="total"><td>Total</td><td style="text-align:right">${money(order.total, currency)}</td></tr>
      </table>
      <hr>
      <p>Pagos:</p>
      ${payments.map((p) => `<p>${escapeHtml(p.splitLabel || p.method)}: ${money(p.amount, currency)}</p>`).join('')}
      <p class="muted">¡Gracias por su visita!</p>
    </body></html>`);
  win.document.close();
  win.focus();
  win.addEventListener('load', () => win.print());
}
