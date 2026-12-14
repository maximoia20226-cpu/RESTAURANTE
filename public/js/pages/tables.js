import { store } from '../store.js';
import { openCheckout, PAYMENT_METHODS } from '../checkout.js';
import {
  $, $$, escapeHtml, money, pageHeader, toast, loading, modal, confirmDialog,
  statusLabel, statusClass, timeAgo, emptyState, copyText,
} from '../ui.js';

function menuUrl(slug, token) {
  const local = ['localhost', '127.0.0.1', ''].includes(location.hostname);
  return local
    ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}cliente.html?slug=${encodeURIComponent(slug)}&mesa=${encodeURIComponent(token)}`
    : `${location.origin}/menu/${encodeURIComponent(slug)}/${encodeURIComponent(token)}`;
}

function renderQr(container, text) {
  container.innerHTML = '';
  if (window.QRCode) {
    new window.QRCode(container, {
      text, width: 190, height: 190,
      colorDark: '#0e1015', colorLight: '#ffffff',
      correctLevel: window.QRCode.CorrectLevel.M,
    });
  } else {
    // No se envía el token a servicios QR de terceros. Añade una librería QR self-hosted si necesitas imagen.
    const p = document.createElement('p');
    p.className = 'form-hint';
    p.textContent = 'Librería QR no cargada. Usa “Copiar enlace” o “Abrir carta”. No se envía el token a terceros.';
    container.appendChild(p);
  }
}

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const [tables, orders] = await Promise.all([store.getTables(), store.getOrders({ limit: 400 })]);
    const activeOrders = orders.filter((o) => !['completed', 'cancelled'].includes(o.status));
    const pushTarget = ctx.consumePushTarget(['order']);
    const targetOrder = activeOrders.find((order) => order.id === pushTarget?.recordId);
    const targetTable = targetOrder && tables.find((table) => table.id === targetOrder.tableId);
    const byTable = new Map();
    for (const o of activeOrders) {
      if (!o.tableId) continue;
      if (!byTable.has(o.tableId)) byTable.set(o.tableId, []);
      byTable.get(o.tableId).push(o);
    }
    const counts = {
      available: tables.filter((t) => t.status === 'available').length,
      occupied: tables.filter((t) => t.status === 'occupied').length,
      reserved: tables.filter((t) => t.status === 'reserved').length,
      cleaning: tables.filter((t) => t.status === 'cleaning').length,
    };
    // Pedidos QR esperando que el mesero confirme que son de clientes sentados.
    const awaiting = activeOrders.filter((o) => o.source === 'qr' && o.status === 'pending');
    const canConfirmQr = ctx.can('owner', 'admin', 'waiter', 'cashier');

    container.innerHTML = `
      ${pageHeader('Mesas del restaurante', 'Estado del salón en tiempo real', `
        ${ctx.can('owner', 'admin') ? '<button class="btn btn-primary" id="newTableBtn">+ Nueva mesa</button>' : ''}
        <button class="btn btn-secondary" id="tablesRefresh">↻ Actualizar</button>
      `)}
      <div class="tables-summary">
        <div class="summary-chip"><span>Disponibles</span><strong style="color:var(--color-green)">${counts.available}</strong></div>
        <div class="summary-chip"><span>Ocupadas</span><strong style="color:var(--color-orange)">${counts.occupied}</strong></div>
        <div class="summary-chip"><span>Reservadas</span><strong style="color:var(--color-blue)">${counts.reserved}</strong></div>
        <div class="summary-chip"><span>Limpiando</span><strong>${counts.cleaning}</strong></div>
      </div>
      ${awaiting.length && canConfirmQr ? `
      <div class="settings-card" style="border-color:rgba(245,158,11,.45);margin-bottom:16px">
        <div class="kanban-head" style="padding:0 0 10px"><h3>⏳ Pedidos QR por confirmar</h3><span>${awaiting.length}</span></div>
        <p style="margin:0 0 10px;font-size:.8rem">Confirma que el pedido es de los clientes sentados en la mesa antes de enviarlo a cocina.</p>
        ${awaiting.map((o) => {
          const tbl = tables.find((x) => x.id === o.tableId);
          return `<div class="kitchen-card pending" style="border-color:rgba(245,158,11,.45);margin-bottom:10px">
            <div class="kitchen-card-head">
              <div><strong>#${o.orderNumber} · ${escapeHtml(o.table?.name || 'Sin mesa')}</strong><br><small>${escapeHtml(o.customerName || 'Cliente')} · ${timeAgo(o.createdAt)}${o.clientIp ? ` · IP ${escapeHtml(o.clientIp)}` : ''}</small></div>
              <span class="badge ${statusClass(tbl?.status || 'available')}">${statusLabel(tbl?.status || 'available')}</span>
            </div>
            <div class="kitchen-items">
              ${(o.items || []).map((i) => `<div class="kitchen-item"><b>${i.quantity}×</b><span>${escapeHtml(i.productName)}</span></div>`).join('')}
            </div>
            ${o.notes ? `<div class="kitchen-note">📝 ${escapeHtml(o.notes)}</div>` : ''}
            <div class="kitchen-card-foot">
              <button class="btn btn-primary btn-sm" data-confirm-qr="${o.id}">Confirmar y enviar a cocina</button>
              <button class="btn btn-danger btn-sm" data-reject-qr="${o.id}">Rechazar</button>
            </div>
          </div>`;
        }).join('')}
      </div>` : ''}
      <div class="tables-grid">
        ${tables.map((t) => {
          const tOrders = byTable.get(t.id) || [];
          const total = tOrders.reduce((s, o) => s + Number(o.total || 0), 0);
          const last = tOrders[0];
          return `<div class="table-card status-${t.status}${t.id === targetTable?.id ? ' push-target' : ''}" data-table="${t.id}">
            <div class="table-icon-circle">${t.seats}</div>
            <div class="table-card-number">${escapeHtml(t.name)}</div>
            <span class="badge ${statusClass(t.status)}">${statusLabel(t.status)}</span>
            <div class="text-muted" style="font-size:.72rem;margin-top:6px">
              ${tOrders.length ? `${tOrders.length} ${tOrders.length === 1 ? 'pedido' : 'pedidos'} · ${money(total, currency)}` : 'Sin pedidos abiertos'}
            </div>
            ${last ? `<div class="table-qr-hint">${escapeHtml(last.customerName || 'Cliente')} · ${timeAgo(last.createdAt)}</div>` : ''}
            <div class="table-card-actions">
              <button class="btn btn-secondary btn-sm" data-qr="${t.id}">QR</button>
              <button class="btn btn-primary btn-sm" data-order="${t.id}">${last ? (ctx.can('owner', 'admin', 'cashier') ? 'Ver / cobrar' : 'Ver pedido') : 'Nueva comanda'}</button>
            </div>
          </div>`;
        }).join('')}
      </div>
    `;

    const openTable = (table, selectedOrderId = null) => {
      const tOrders = byTable.get(table.id) || [];
      const latest = tOrders.find((order) => order.id === selectedOrderId) || tOrders[0];
      const mesaTotal = tOrders.reduce((s, o) => s + Number(o.total || 0), 0);
      const mesaPay = !tOrders.length ? 'unpaid'
        : tOrders.every((o) => o.paymentStatus === 'paid') ? 'paid'
        : tOrders.some((o) => o.paymentStatus !== 'unpaid') ? 'partial' : 'unpaid';
      const body = `
        <div class="settings-row"><span class="label">Estado</span><span class="badge ${statusClass(table.status)}">${statusLabel(table.status)}</span></div>
        <div class="settings-row"><span class="label">Capacidad</span><span class="value">${table.seats} personas</span></div>
        <div class="settings-row"><span class="label">Pedidos abiertos</span><span class="value">${tOrders.length}</span></div>
        ${tOrders.length ? `${tOrders.map((order, idx) => `
          <div style="${idx ? 'margin-top:16px;padding-top:14px;border-top:1px dashed var(--border-subtle)' : 'margin-top:18px'}">
            <div class="panel-head"><h3 class="panel-title">Pedido #${order.orderNumber}</h3><span class="badge ${statusClass(order.status)}">${statusLabel(order.status)}</span></div>
            <div class="text-muted" style="font-size:.72rem;margin:2px 0 8px">🕐 ${new Date(order.createdAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })} · ${timeAgo(order.createdAt)} · ${escapeHtml(order.customerName || 'Cliente')}</div>
            <div class="mini-list">
              ${(order.items || []).map((i) => `<div class="mini-list-row"><span class="left">${i.quantity}× ${escapeHtml(i.productName)}</span><strong>${money(i.unitPrice * i.quantity, currency)}</strong></div>`).join('')}
            </div>
          </div>`).join('')}
          <div class="settings-row" style="margin-top:14px"><span class="label">Total de la mesa</span><span class="value" style="font-size:1.15rem">${money(mesaTotal, currency)}</span></div>
          <div class="settings-row"><span class="label">Pago</span><span class="badge ${statusClass(mesaPay)}">${statusLabel(mesaPay)}</span></div>`
        : '<p class="confirm-text" style="margin-top:16px">Esta mesa no tiene pedidos abiertos.</p>'}
      `;
      const footer = `
        <button class="btn btn-secondary" data-modal-close>Cerrar</button>
        ${table.status !== 'occupied' ? '<button class="btn btn-secondary" id="tableOpenBtn">Abrir mesa</button>' : ''}
        ${table.status === 'occupied' && !tOrders.length ? '<button class="btn btn-secondary" id="tableCloseBtn">Cerrar mesa</button>' : ''}
        ${latest ? `<button class="btn btn-secondary" id="tableQrBtn">Ver QR</button>
                    ${ctx.can('owner', 'admin', 'cashier') ? (tOrders.length > 1
                      ? `<button class="btn btn-success" id="tableCheckoutAll">Cobrar mesa ${money(tOrders.reduce((s, o) => s + Number(o.total || 0), 0), currency)}</button>`
                      : `<button class="btn btn-success" id="tableCheckout">Cobrar ${money(latest.total, currency)}</button>`) : ''}` : ''}
        <button class="btn btn-primary" id="tableNewOrder">${latest ? 'Nueva comanda' : 'Abrir comanda'}</button>
      `;
      const overlay = modal.open({ title: table.name, body, footer, size: 'md' });
      overlay.querySelector('#tableOpenBtn')?.addEventListener('click', async () => {
        try {
          loading(true);
          await store.openTable(table.id);
          modal.close();
          toast('Mesa abierta', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
      overlay.querySelector('#tableCloseBtn')?.addEventListener('click', async () => {
        try {
          loading(true);
          await store.closeTable(table.id);
          modal.close();
          toast('Mesa cerrada', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
      overlay.querySelector('#tableNewOrder')?.addEventListener('click', () => {
        modal.close();
        localStorage.setItem(`rp_pos_table_${restaurant.id}`, table.id);
        ctx.navigate('pos');
      });
      overlay.querySelector('#tableQrBtn')?.addEventListener('click', () => { modal.close(); showQr(table); });
      overlay.querySelector('#tableCheckout')?.addEventListener('click', async () => {
        modal.close();
        loading(true);
        try {
          const order = await store.getOrder(latest.id);
          await openCheckout(order, { currency, onDone: () => ctx.refresh() });
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
      overlay.querySelector('#tableCheckoutAll')?.addEventListener('click', () => {
        const granTotal = tOrders.reduce((s, o) => s + Number(o.total || 0), 0);
        modal.open({
          title: `Cobrar ${table.name}`,
          size: 'sm',
          body: `<p class="confirm-text">Se cobrarán <strong>${tOrders.length} pedidos</strong> por un total de <strong>${money(granTotal, currency)}</strong>.</p>
            <div class="form-group" style="margin-top:12px"><label class="form-label">Método de pago</label>
            <select class="form-select" id="chargeAllMethod">${PAYMENT_METHODS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>`,
          footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-success" id="chargeAllConfirm">Cobrar todo</button>`,
        });
        $('#chargeAllConfirm').addEventListener('click', async () => {
          const method = $('#chargeAllMethod').value;
          try {
            loading(true);
            for (const o of [...tOrders].reverse()) {
              const full = await store.getOrder(o.id);
              const paid = (full.payments || []).filter((x) => x.status === 'completed').reduce((s, x) => s + Number(x.amount || 0), 0);
              const pending = Math.max(Number(full.total || 0) - paid, 0);
              if (pending > 0.009) await store.addPayment(o.id, pending, method, `Mesa ${table.name}`);
            }
            modal.close();
            toast('Mesa cobrada por completo', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
          finally { loading(false); }
        });
      });
    };

    const showQr = (table) => {
      const url = menuUrl(restaurant.slug, table.qrToken);
      const body = `
        <div class="qr-wrap">
          <div class="qr-box" id="tableQrCanvas"></div>
          <div class="qr-copy">
            <p class="text-muted" style="font-size:.82rem">El cliente escanea este código y pide desde su celular. El pedido llega al personal para confirmarlo antes de cocina.</p>
            <code id="qrUrl">${escapeHtml(url)}</code>
            <div class="flex gap-1" style="flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" id="copyQrLink">Copiar enlace</button>
              <a class="btn btn-secondary btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener">Abrir carta</a>
              ${ctx.can('owner', 'admin') ? '<button class="btn btn-secondary btn-sm" id="regenToken">Regenerar QR</button>' : ''}
            </div>
            <p class="form-hint">Si regeneras el QR, el código anterior deja de funcionar.</p>
          </div>
        </div>`;
      const overlay = modal.open({ title: `QR · ${table.name}`, body, size: 'md' });
      renderQr(overlay.querySelector('#tableQrCanvas'), url);
      overlay.querySelector('#copyQrLink').addEventListener('click', async () => {
        await copyText(url);
        toast('Enlace copiado', 'success');
      });
      overlay.querySelector('#regenToken')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Regenerar QR', 'El código actual dejará de funcionar. ¿Continuar?', 'Regenerar', true);
        if (!ok) return;
        try {
          loading(true);
          const token = await store.regenerateTableToken(table.id);
          toast('Nuevo QR generado', 'success');
          modal.close();
          ctx.refresh();
          setTimeout(() => showQr({ ...table, qrToken: token }), 250);
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    };

    const openNewTable = () => {
      modal.open({
        title: 'Nueva mesa',
        size: 'sm',
        body: `<form id="newTableForm" class="form-grid">
          <div class="form-group" style="margin:0"><label class="form-label">Número</label><input class="form-input plain" name="number" type="number" min="1" required value="${tables.length + 1}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Capacidad</label><input class="form-input plain" name="seats" type="number" min="1" value="4" required></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Nombre</label><input class="form-input plain" name="name" placeholder="Mesa 11, Terraza 2…" value="Mesa ${tables.length + 1}"></div>
        </form>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="saveTable">Crear mesa</button>`,
      });
      $('#saveTable').addEventListener('click', async () => {
        const form = $('#newTableForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        try {
          loading(true);
          await store.createTable(data);
          modal.close();
          toast('Mesa creada', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    };

    container.onclick = async (e) => {
      const confirmQr = e.target.closest('[data-confirm-qr]');
      if (confirmQr) {
        try {
          loading(true);
          await store.confirmQrOrder(confirmQr.dataset.confirmQr);
          toast('Pedido confirmado y enviado a cocina', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
        return;
      }
      const rejectQr = e.target.closest('[data-reject-qr]');
      if (rejectQr) {
        const ok = await confirmDialog('Rechazar pedido', 'Se cancelará el pedido y ese QR quedará bloqueado 15 minutos. ¿Continuar?', 'Rechazar', true);
        if (!ok) return;
        try {
          loading(true);
          await store.rejectQrOrder(rejectQr.dataset.rejectQr);
          toast('Pedido rechazado', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
        return;
      }
      const qrBtn = e.target.closest('[data-qr]');
      const orderBtn = e.target.closest('[data-order]');
      const card = e.target.closest('[data-table]');
      if (qrBtn) {
        const table = tables.find((t) => t.id === qrBtn.dataset.qr);
        if (table) showQr(table);
        return;
      }
      if (orderBtn) {
        const table = tables.find((t) => t.id === orderBtn.dataset.order);
        if (table) openTable(table);
        return;
      }
      if (card) {
        const table = tables.find((t) => t.id === card.dataset.table);
        if (table) openTable(table);
      }
    };

    $('#tablesRefresh').addEventListener('click', () => ctx.refresh());
    $('#newTableBtn')?.addEventListener('click', openNewTable);

    if (targetTable && targetOrder) {
      const targetCard = [...container.querySelectorAll('[data-table]')]
        .find((card) => card.dataset.table === targetTable.id);
      targetCard?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      openTable(targetTable, targetOrder.id);
    }

    return () => {};
  },
};
