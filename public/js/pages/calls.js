import { store } from '../store.js';
import { activatePushNotifications, isNotificationSoundEnabled, toggleNotificationSound } from '../notifications.js?v=4';
import {
  $, $$, escapeHtml, pageHeader, toast, loading, timeAgo, statusLabel,
  statusClass, emptyState,
} from '../ui.js';

export default {
  async render(container, ctx) {
    const calls = await store.getWaiterCalls();
    const canEnablePhoneAlerts = !store.isDemo() && store.getRole() === 'waiter';
    const pushTarget = ctx.consumePushTarget(['call', 'bill']);
    const targetCall = calls.find((call) => call.id === pushTarget?.recordId);
    let filter = targetCall ? (targetCall.status === 'pending' ? 'pending' : 'all') : 'pending';

    const render = () => {
      const visible = filter === 'all' ? calls : calls.filter((c) => c.status === filter);
      const pending = calls.filter((c) => c.status === 'pending').length;
      const attending = calls.filter((c) => c.status === 'attending').length;
      const resolved = calls.filter((c) => c.status === 'resolved').length;

      container.innerHTML = `
        ${pageHeader('Llamados del salón', 'Clientes que necesitan asistencia', `
          ${ctx.can('owner', 'admin') ? `<button class="btn btn-secondary" id="callsSound">${isNotificationSoundEnabled() ? '🔔 Sonido activo' : '🔕 Sonido apagado'}</button>` : ''}
          ${canEnablePhoneAlerts ? '<button class="btn btn-secondary" id="callsPush">📱 Activar avisos del teléfono</button>' : ''}
          <button class="btn btn-secondary" id="callsRefresh">↻ Actualizar</button>
        `)}
        <div class="tables-summary">
          <div class="summary-chip"><span>Pendientes</span><strong style="color:var(--color-orange)">${pending}</strong></div>
          <div class="summary-chip"><span>Atendiendo</span><strong style="color:var(--color-blue)">${attending}</strong></div>
          <div class="summary-chip"><span>Resueltos</span><strong style="color:var(--color-green)">${resolved}</strong></div>
          <div class="summary-chip"><span>Total</span><strong>${calls.length}</strong></div>
        </div>
        <div class="toolbar">
          <div class="filter-pills">
            ${[['pending','Pendientes'],['attending','Atendiendo'],['resolved','Resueltos'],['all','Todos']].map(([v,l]) => `<button class="filter-pill ${filter === v ? 'active' : ''}" data-filter="${v}">${l}</button>`).join('')}
          </div>
        </div>
        ${visible.length ? `<div class="calls-grid">
          ${visible.map((c) => `<div class="call-card ${c.status}${c.id === pushTarget?.recordId ? ' push-target' : ''}" data-call="${escapeHtml(c.id)}">
            <div class="call-card-head">
              <div><strong>${escapeHtml(c.table?.name || 'Mesa')}</strong><div class="text-muted" style="font-size:.75rem">${escapeHtml(c.reason)}</div></div>
              <span class="badge ${statusClass(c.status)}">${statusLabel(c.status)}</span>
            </div>
            <p>${c.status === 'pending' ? 'El cliente está esperando atención.' : c.status === 'attending' ? 'Un mesero ya está atendiendo el llamado.' : `Resuelto ${timeAgo(c.resolvedAt)}.`}</p>
            <div class="text-muted" style="font-size:.72rem">Creado ${timeAgo(c.createdAt)}</div>
            <div class="call-card-foot">
              ${c.status === 'pending' ? `<button class="btn btn-primary btn-sm" data-attend="${c.id}">Atender</button>` : ''}
              ${c.status !== 'resolved' ? `<button class="btn btn-success btn-sm" data-resolve="${c.id}">Resolver</button>` : ''}
              <button class="btn btn-secondary btn-sm" data-table="${c.tableId || ''}">Ver mesa</button>
            </div>
          </div>`).join('')}
        </div>` : emptyState('🔔', 'Sin llamados', 'Los llamados de los clientes aparecerán aquí en tiempo real.')}
      `;

      const targetCard = pushTarget && [...container.querySelectorAll('[data-call]')]
        .find((card) => card.dataset.call === pushTarget.recordId);
      targetCard?.scrollIntoView({ behavior: 'smooth', block: 'center' });

      $$('[data-filter]').forEach((btn) => btn.addEventListener('click', () => { filter = btn.dataset.filter; render(); }));
      // El sonido queda siempre activo; solo el propietario/administrador puede apagarlo.
    if (!ctx.can('owner', 'admin') && !isNotificationSoundEnabled()) toggleNotificationSound();
    $('#callsSound')?.addEventListener('click', () => {
        const enabled = toggleNotificationSound();
        $('#callsSound').textContent = enabled ? '🔔 Sonido activo' : '🔕 Sonido apagado';
      });
      $('#callsPush')?.addEventListener('click', async () => {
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
      $('#callsRefresh').addEventListener('click', () => ctx.refresh());
    };

    render();

    container.onclick = async (e) => {
      const attend = e.target.closest('[data-attend]');
      const resolve = e.target.closest('[data-resolve]');
      const table = e.target.closest('[data-table]');
      try {
        if (attend) {
          loading(true);
          await store.updateWaiterCall(attend.dataset.attend, 'attending');
          toast('Llamado en atención', 'success');
          ctx.refresh();
        } else if (resolve) {
          loading(true);
          await store.updateWaiterCall(resolve.dataset.resolve, 'resolved');
          toast('Llamado resuelto', 'success');
          ctx.refresh();
        } else if (table && table.dataset.table) {
          ctx.navigate('tables');
        }
      } catch (err) { toast(err.message, 'error'); }
      finally { loading(false); }
    };

    return () => {};
  },
};
