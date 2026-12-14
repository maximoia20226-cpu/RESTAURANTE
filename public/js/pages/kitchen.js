import { store } from '../store.js';
import { openCheckout } from '../checkout.js';
import { activatePushNotifications, isNotificationSoundEnabled, toggleNotificationSound } from '../notifications.js?v=4';
import {
  $, $$, escapeHtml, money, pageHeader, toast, loading, elapsed, emptyState,
  statusLabel, statusClass, timeAgo,
} from '../ui.js';

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const orders = await store.getOrders({ limit: 300 });
    const active = orders.filter((o) => !['completed', 'cancelled'].includes(o.status));
    // Pedidos de la carta QR que esperan aprobación del personal.
    const awaiting = active.filter((o) => o.source === 'qr' && o.status === 'pending');
    const activeConfirmed = active.filter((o) => !(o.source === 'qr' && o.status === 'pending'));
    const pushTarget = ctx.consumePushTarget(['order']);

    const columns = [
      { key: 'pending', title: 'Pendientes', hint: 'Nuevos', icon: '🕐' },
      { key: 'preparing', title: 'En preparación', hint: 'En cocina', icon: '🔥' },
      { key: 'ready', title: 'Listos', hint: 'Para entregar', icon: '✅' },
      { key: 'served', title: 'Servidos', hint: 'Entregados', icon: '🍽️' },
    ];
    const canCollect = ctx.can('owner', 'admin', 'cashier');
    const canEnablePhoneAlerts = !store.isDemo() && store.getRole() === 'kitchen';
    const canManageSound = ctx.can('owner', 'admin');
    // El sonido queda siempre activo; solo el propietario/administrador puede apagarlo.
    if (!canManageSound && !isNotificationSoundEnabled()) toggleNotificationSound();

    const byStatus = (status) => activeConfirmed.filter((o) => (o.kitchenStatus || o.status) === status);

    container.innerHTML = `
      ${pageHeader('Cocina en vivo', 'Las comandas se actualizan automáticamente', `
        ${canManageSound ? `<button class="btn btn-secondary" id="kitchenSound">${isNotificationSoundEnabled() ? '🔔 Sonido activo' : '🔕 Sonido apagado'}</button>` : ''}
        ${canEnablePhoneAlerts ? '<button class="btn btn-secondary" id="kitchenPush">📱 Activar avisos del teléfono</button>' : ''}
        <button class="btn btn-secondary" id="kitchenRefresh">↻ Actualizar</button>
      `)}
      <div class="tables-summary">
        <div class="summary-chip"><span>⏳ Esperando mesero</span><strong>${awaiting.length}</strong></div>
        ${columns.map((c) => `<div class="summary-chip"><span>${c.icon} ${c.title}</span><strong>${byStatus(c.key).length}</strong></div>`).join('')}
      </div>
      <div class="kanban">
        ${columns.map((col) => {
          const list = byStatus(col.key);
          return `<div class="kanban-col">
            <div class="kanban-head"><h3>${col.icon} ${col.title}</h3><span>${list.length} · ${col.hint}</span></div>
            <div class="kanban-body">
              ${list.length ? list.map((o) => `
                <div class="kitchen-card ${col.key}${o.id === pushTarget?.recordId ? ' push-target' : ''}" data-order="${o.id}">
                  <div class="kitchen-card-head">
                    <div><strong>#${o.orderNumber} · ${escapeHtml(o.table?.name || 'Sin mesa')}</strong><br><small>${escapeHtml(o.customerName || 'Cliente')} · ${timeAgo(o.createdAt)}</small></div>
                    <span class="badge ${statusClass(o.kitchenStatus || o.status)}">${elapsed(o.createdAt)}</span>
                  </div>
                  <div class="kitchen-items">
                    ${(o.items || []).map((i) => `<div class="kitchen-item"><b>${i.quantity}×</b><span>${escapeHtml(i.productName)} ${i.notes ? `<em>· ${escapeHtml(i.notes)}</em>` : ''}</span></div>`).join('')}
                  </div>
                  ${o.notes ? `<div class="kitchen-note">📝 ${escapeHtml(o.notes)}</div>` : ''}
                  <div class="kitchen-card-foot">
                    ${col.key === 'pending' ? `<button class="btn btn-primary btn-sm" data-action="preparing" data-id="${o.id}">Empezar</button>` : ''}
                    ${col.key === 'preparing' ? `<button class="btn btn-success btn-sm" data-action="ready" data-id="${o.id}">Marcar listo</button>` : ''}
                    ${col.key === 'ready' ? `<button class="btn btn-primary btn-sm" data-action="served" data-id="${o.id}">Entregar</button>` : ''}
                    ${col.key === 'served' && canCollect && o.paymentStatus !== 'paid' ? `<button class="btn btn-success btn-sm" data-pay="${o.id}">Cobrar ${money(o.total, currency)}</button>` : ''}
                    ${col.key === 'served' && canCollect && o.paymentStatus === 'paid' ? `<span class="badge badge-green">Pagado</span>` : ''}
                  </div>
                </div>`).join('') : `<div class="empty-state" style="padding:30px 12px"><div class="empty-icon">${col.icon}</div><p>Sin comandas</p></div>`}
            </div>
          </div>`;
        }).join('')}
      </div>
    `;

    const targetCard = pushTarget && [...container.querySelectorAll('[data-order]')]
      .find((card) => card.dataset.order === pushTarget.recordId);
    targetCard?.scrollIntoView({ behavior: 'smooth', block: 'center' });

    container.onclick = async (e) => {
      const action = e.target.closest('[data-action]');
      const pay = e.target.closest('[data-pay]');
      if (action) {
        const id = action.dataset.id;
        try {
          loading(true);
          await store.updateKitchenStatus(id, action.dataset.action);
          toast('Comanda actualizada', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
        return;
      }
      if (pay) {
        if (!canCollect) return;
        try {
          loading(true);
          const order = await store.getOrder(pay.dataset.pay);
          await openCheckout(order, { currency, onDone: () => ctx.refresh() });
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      }
    };

    $('#kitchenSound')?.addEventListener('click', () => {
      const enabled = toggleNotificationSound();
      $('#kitchenSound').textContent = enabled ? '🔔 Sonido activo' : '🔕 Sonido apagado';
    });
    $('#kitchenPush')?.addEventListener('click', async () => {
      try {
        loading(true);
        await activatePushNotifications(store);
        toast('Avisos activados en este teléfono.', 'success');
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        loading(false);
      }
    });
    $('#kitchenRefresh').addEventListener('click', () => ctx.refresh());

    const timer = setInterval(() => {
      $$('.kitchen-card').forEach((card) => {
        const badge = card.querySelector('.kitchen-card-head .badge');
        const order = active.find((o) => o.id === card.dataset.order);
        if (badge && order) badge.textContent = elapsed(order.createdAt);
      });
    }, 1000);
    return () => clearInterval(timer);
  },
};
