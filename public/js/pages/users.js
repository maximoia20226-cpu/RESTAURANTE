import { store } from '../store.js';
import {
  $, escapeHtml, pageHeader, toast, loading, modal, confirmDialog, roleLabel,
  initials, formatDate, money,
} from '../ui.js';

const ROLES = [
  ['owner', 'Propietario'],
  ['admin', 'Administrador'],
  ['waiter', 'Mesero'],
  ['cashier', 'Cajero'],
  ['kitchen', 'Cocina'],
];

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const isSuperAdmin = store.isPlatformAdmin();
    const canManage = isSuperAdmin || ['owner', 'admin'].includes(store.getRole());
    const canChangePlan = isSuperAdmin || store.isDemo();
    const [members, plans, tables, planUsage, memberAdminIds] = await Promise.all([
      store.getMemberships(),
      canManage ? store.getPlans() : Promise.resolve([]),
      store.getTables(),
      canManage ? store.getPlanUsage().catch(() => null) : Promise.resolve(null),
      store.getPlatformAdminMemberIds().catch(() => []),
    ]);
    // El superadministrador tiene acceso global y no forma parte del equipo del local.
    const teamMembers = members.filter((m) => !memberAdminIds.includes(m.userId));
    const hiddenAdmins = members.length - teamMembers.length;
    const subscription = canManage ? store.getSubscription() : null;
    const currentPlan = canManage
      ? (plans.find((p) => p.id === (subscription?.planId || restaurant.plan)) || plans[1] || plans[0])
      : null;
    const me = store.getUser();
    const platformAdmins = isSuperAdmin ? await store.getPlatformAdmins().catch(() => []) : [];
    const mobilePayment = restaurant.settings?.mobilePayment || {};
    const limitHint = planUsage && (!planUsage.canAddUser || !planUsage.canAddLocale)
      ? `Tu plan ${planUsage.planName} ya alcanzó el límite de ${!planUsage.canAddUser && !planUsage.canAddLocale ? 'usuarios y locales' : (!planUsage.canAddUser ? 'usuarios' : 'locales')}. ${canChangePlan ? 'Cambia a un plan superior para ampliar.' : 'Pide al administrador de la plataforma que amplíe el plan.'}`
      : '';

    const renderMembers = () => teamMembers.map((m) => `
      <div class="member-row">
        <div class="member-avatar">${initials(m.profile?.fullName || m.profile?.email || '')}</div>
        <div class="member-info">
          <strong>${escapeHtml(m.profile?.fullName || 'Usuario')} ${m.userId === me?.id ? '<span class="mini-tag green">Tú</span>' : ''}</strong>
          <span>${escapeHtml(m.profile?.email || '')}</span>
        </div>
        <select class="role-select" data-role="${m.id}" ${m.userId === me?.id ? 'disabled' : ''}>
          ${ROLES.map(([v, l]) => `<option value="${v}" ${m.role === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        ${m.userId === me?.id ? '' : `<button class="btn btn-danger btn-sm" data-remove-member="${m.id}">×</button>`}
      </div>`).join('');

    const settingsForm = `
      <form id="restaurantForm">
        <div class="form-grid">
          <div class="form-group" style="margin:0"><label class="form-label">Nombre del local</label><input class="form-input plain" name="name" value="${escapeHtml(restaurant.name)}" required></div>
          <div class="form-group" style="margin:0"><label class="form-label">Slug público</label><input class="form-input plain" name="slug" value="${escapeHtml(restaurant.slug)}" required></div>
          <div class="form-group" style="margin:0"><label class="form-label">Teléfono</label><input class="form-input plain" name="phone" value="${escapeHtml(restaurant.phone || '')}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Correo</label><input class="form-input plain" name="email" type="email" value="${escapeHtml(restaurant.email || '')}"></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Dirección</label><input class="form-input plain" name="address" value="${escapeHtml(restaurant.address || '')}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Moneda</label><select class="form-select" name="currency">${[['USD','Dólares (USD)'],['EUR','Euros (EUR)'],['MXN','Pesos MX (MXN)'],['COP','Pesos CO (COP)'],['PEN','Soles (PEN)'],['CLP','Pesos CL (CLP)'],['ARS','Pesos AR (ARS)'],['VES','Bolívares (VES)']].map(([c, l]) => `<option value="${c}" ${restaurant.currency === c ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="form-group" style="margin:0"><label class="form-label">Impuesto (%)</label><input class="form-input plain" name="taxRate" type="number" min="0" step="0.01" value="${restaurant.taxRate ?? 12}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Servicio (%)</label><input class="form-input plain" name="serviceCharge" type="number" min="0" step="0.01" value="${restaurant.serviceCharge ?? 0}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Logo (URL)</label><input class="form-input plain" name="logoUrl" value="${escapeHtml(restaurant.logoUrl || '')}"></div>
          <div class="form-group full" style="margin:12px 0 0;padding:14px;border:1px solid var(--border-subtle);border-radius:12px">
            <label class="form-label" style="display:flex;align-items:center;gap:8px">
              <input name="mobilePaymentEnabled" type="checkbox" ${mobilePayment.enabled ? 'checked' : ''}>
              Habilitar Pago Móvil para clientes
            </label>
            <p class="form-hint">Los clientes verán estos datos al pagar. El pago solo se confirma cuando un administrador aprueba el comprobante.</p>
            <div class="form-grid">
              <div class="form-group" style="margin:0"><label class="form-label">Banco</label><input class="form-input plain" name="mobilePaymentBank" data-mobile-payment value="${escapeHtml(mobilePayment.bank || '')}" placeholder="Banco receptor"></div>
              <div class="form-group" style="margin:0"><label class="form-label">Teléfono Pago Móvil</label><input class="form-input plain" name="mobilePaymentPhone" data-mobile-payment type="tel" value="${escapeHtml(mobilePayment.phone || '')}" placeholder="0412-1234567"></div>
              <div class="form-group" style="margin:0"><label class="form-label">Cédula / RIF</label><input class="form-input plain" name="mobilePaymentIdNumber" data-mobile-payment value="${escapeHtml(mobilePayment.idNumber || '')}" placeholder="V-12345678"></div>
              <div class="form-group" style="margin:0"><label class="form-label">Titular de la cuenta</label><input class="form-input plain" name="mobilePaymentAccountHolder" data-mobile-payment value="${escapeHtml(mobilePayment.accountHolder || '')}" placeholder="Nombre del titular"></div>
            </div>
          </div>
          <div class="form-group full" style="margin:12px 0 0;padding:14px;border:1px solid var(--border-subtle);border-radius:12px">
            <label class="checkbox-line">
              <input name="qrRequireOpenTable" type="checkbox" ${restaurant.settings?.qrRequireOpenTable ? 'checked' : ''}>
              <span>Exigir que el mesero abra la mesa antes de pedidos QR</span>
            </label>
            <p class="form-hint" style="margin:6px 0 0">Recomendado. El cliente no podrá pedir hasta que el personal abra la mesa desde Mesas → Abrir mesa.</p>
          </div>
        </div>
        <button class="btn btn-primary mt-2" id="saveSettings" type="button">Guardar ajustes</button>
      </form>`;

    const platformAdminsCard = isSuperAdmin ? `
          <div class="settings-card mt-2">
            <h3>Superadministradores</h3>
            <p>Ven y administran todos los locales de la plataforma.</p>
            <div id="platformAdminList" style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px">
              ${platformAdmins.length ? platformAdmins.map((a) => `
                <div class="settings-row" style="margin:0">
                  <span class="value" style="text-align:left;overflow-wrap:anywhere">${escapeHtml(a.email)}</span>
                  ${String(a.email).toLowerCase() === String(me?.email || '').toLowerCase()
                    ? '<span class="mini-tag green">Tú</span>'
                    : `<button class="btn btn-danger btn-sm" data-remove-platform-admin="${escapeHtml(a.email)}">×</button>`}
                </div>`).join('') : '<p class="text-muted" style="font-size:.8rem;margin:0">No hay superadministradores registrados.</p>'}
            </div>
            <div class="form-group" style="margin:0">
              <label class="form-label">Agregar superadministrador</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <input class="form-input plain" id="newPlatformAdminEmail" type="email" placeholder="correo@ejemplo.com" style="flex:1 1 180px">
                <button class="btn btn-secondary" id="addPlatformAdminBtn">Agregar</button>
              </div>
              <div class="form-hint">El correo debe tener una cuenta registrada en la plataforma.</div>
            </div>
          </div>` : '';

    const dangerCard = isSuperAdmin ? `
          <div class="settings-card mt-2" style="border-color:rgba(239,68,68,.42)">
            <h3 style="color:#f87171">Zona peligrosa</h3>
            <p>Elimina este local con su carta, mesas, pedidos, equipo y suscripción. No se puede deshacer.</p>
            <div class="settings-row" style="margin:0">
              <span class="label">${escapeHtml(restaurant.name)}</span>
              <button class="btn btn-danger btn-sm" id="deleteRestaurantBtn" ${store.getRestaurants().length <= 1 ? 'disabled title="Necesitas al menos otro local"' : ''}>Eliminar local</button>
            </div>
            ${store.getRestaurants().length <= 1 ? '<div class="form-hint">Crea otro local antes de eliminar este.</div>' : ''}
          </div>` : '';

    const manageColumn = canManage ? `
        <div>
          <div class="plan-box">
            <div style="display:flex;justify-content:space-between;align-items:flex-start">
              <div><h4>Plan ${escapeHtml(currentPlan?.name || 'Pro')}</h4><p>${subscription?.status === 'trialing' ? 'Período de prueba' : 'Suscripción activa'}</p></div>
              <span class="badge badge-green">${escapeHtml((subscription?.status || 'active').toUpperCase())}</span>
            </div>
            <div class="plan-price">${money(currentPlan?.priceMonthly || 0, 'USD')}<span style="font-size:.8rem;color:var(--text-muted);font-weight:400">/mes</span></div>
            <div class="plan-features">${(currentPlan?.features || []).map((f) => `<span>✓ ${escapeHtml(f)}</span>`).join('')}</div>
            ${planUsage ? `
              <div class="settings-row" style="margin:10px 0 0"><span class="label">Usuarios</span><span class="value">${planUsage.users} / ${planUsage.maxUsers ?? '∞'}</span></div>
              <div class="settings-row" style="margin:0"><span class="label">Locales</span><span class="value">${planUsage.locales} / ${planUsage.maxLocales ?? '∞'}</span></div>
              ${limitHint ? `<div class="form-hint" style="margin-top:8px">${escapeHtml(limitHint)}</div>` : ''}
            ` : ''}
            ${canChangePlan ? `
            <div class="form-group mt-2" style="margin-bottom:0">
              <label class="form-label">Cambiar plan</label>
              <select class="form-select" id="planSelect">${plans.map((p) => `<option value="${p.id}" ${p.id === currentPlan?.id ? 'selected' : ''}>${escapeHtml(p.name)} · ${money(p.priceMonthly, 'USD')}/mes</option>`).join('')}</select>
            </div>` : `
            <div class="form-hint" style="margin-top:10px">Solo el administrador de la plataforma puede cambiar el plan.</div>`}
          </div>

          <div class="settings-card mt-2">
            <h3>Accesos rápidos</h3>
            <p>Comparte la carta con tus clientes.</p>
            <div class="settings-row"><span class="label">Carta pública</span><button class="btn btn-secondary btn-sm" id="copyPublic">Copiar enlace</button></div>
            <div class="settings-row"><span class="label">Modo de datos</span><span class="value">${store.isDemo() ? 'Demo local' : 'Supabase'}</span></div>
            <div class="settings-row"><span class="label">Mesas activas</span><span class="value">${tables.length}</span></div>
            <div class="settings-row"><span class="label">Creado</span><span class="value">${formatDate(restaurant.createdAt)}</span></div>
          </div>

          <div class="settings-card mt-2">
            <h3>Multi-local</h3>
            <p>Crea otro restaurante y administra ambos desde la misma cuenta.</p>
            ${planUsage ? `<div class="settings-row" style="margin:0 0 10px"><span class="label">Locales usados</span><span class="value">${planUsage.locales} / ${planUsage.maxLocales ?? '∞'}</span></div>` : ''}
            <button class="btn btn-secondary w-full" id="newRestaurantBtn" ${planUsage && !planUsage.canAddLocale ? 'disabled' : ''}>+ Crear nuevo local</button>
            ${planUsage && !planUsage.canAddLocale ? `<div class="form-hint">Tu plan ${escapeHtml(planUsage.planName)} permite ${planUsage.maxLocales} ${planUsage.maxLocales === 1 ? 'local' : 'locales'}. ${canChangePlan ? 'Cambia de plan para crear más.' : 'Pide al administrador de la plataforma que amplíe el plan.'}</div>` : ''}
          </div>
          ${platformAdminsCard}
          ${dangerCard}
        </div>` : '';

    container.innerHTML = `
      ${pageHeader('Usuarios y ajustes', canManage ? 'Equipo, configuración del local y plan' : 'Equipo y configuración del local', `
        <button class="btn btn-secondary" id="publicMenuBtn">Abrir carta pública</button>
      `)}
      <div class="settings-grid${canManage ? '' : ' settings-grid-single'}">
        <div>
          <div class="data-table-card">
            <div style="padding:18px 20px;border-bottom:1px solid var(--border-subtle);display:flex;align-items:center;justify-content:space-between">
              <div><h3 style="color:#fff;font-size:1.05rem">Equipo del local</h3><p class="text-muted" style="font-size:.76rem">${teamMembers.length} ${teamMembers.length === 1 ? 'usuario' : 'usuarios'} con acceso${planUsage ? ` · plan ${escapeHtml(planUsage.planName)}: ${planUsage.users}/${planUsage.maxUsers ?? '∞'}` : ''}</p></div>
              <button class="btn btn-primary btn-sm" id="inviteBtn" ${planUsage && !planUsage.canAddUser ? 'disabled' : ''}>+ Invitar usuario</button>
            </div>
            ${hiddenAdmins ? '<div class="form-hint" style="padding:0 20px 10px;margin:0">El superadministrador tiene acceso global y no ocupa un lugar en el equipo.</div>' : ''}
            ${planUsage && !planUsage.canAddUser ? `<div class="form-hint" style="padding:0 20px 14px;margin:0">Tu plan ${escapeHtml(planUsage.planName)} permite hasta ${planUsage.maxUsers} usuarios. Cambia de plan para agregar más.</div>` : ''}
            <div style="padding:0 20px">${renderMembers()}</div>
          </div>

          <div class="settings-card mt-2">
            <h3>Configuración del restaurante</h3>
            <p>Estos datos aparecen en la carta QR y en los recibos.</p>
            ${settingsForm}
          </div>
        </div>
        ${manageColumn}
      </div>
    `;

    const publicUrl = (() => {
      const local = ['localhost', '127.0.0.1', ''].includes(location.hostname);
      const token = tables[0]?.qrToken || '';
      return local
        ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}cliente.html?slug=${encodeURIComponent(restaurant.slug)}&mesa=${encodeURIComponent(token)}`
        : `${location.origin}/menu/${encodeURIComponent(restaurant.slug)}/${encodeURIComponent(token)}`;
    })();

    $('#publicMenuBtn').addEventListener('click', () => window.open(publicUrl, '_blank'));
    $('#copyPublic')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(publicUrl); toast('Enlace copiado', 'success'); }
      catch { toast(publicUrl, 'info', 8000); }
    });

    const inviteRoles = ROLES.filter(([v]) => {
      if (canManage) return v !== 'owner';
      return ['waiter', 'cashier', 'kitchen'].includes(v);
    });

    $('#inviteBtn').addEventListener('click', () => {
      modal.open({
        title: 'Invitar usuario',
        size: 'sm',
        body: `<form id="inviteForm" class="form-grid">
          <div class="form-group full" style="margin:0"><label class="form-label">Nombre completo</label><input class="form-input plain" name="fullName" required></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Correo</label><input class="form-input plain" name="email" type="email" required><div class="form-hint">Usa un correo que no pertenezca a otro restaurante.</div></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Contraseña temporal</label><input class="form-input plain" name="password" type="password" minlength="12" maxlength="200" required><div class="form-hint">Mínimo 12 caracteres. El usuario podrá cambiarla después.</div></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Rol</label><select class="form-select" name="role">${inviteRoles.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
        </form>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="saveInvite">Crear usuario</button>`,
      });
      $('#saveInvite').addEventListener('click', async () => {
        const form = $('#inviteForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        try {
          loading(true);
          await store.inviteUser(data);
          modal.close(); toast('Usuario creado y agregado al local', 'success'); ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    });

    container.onchange = async (e) => {
      const roleSelect = e.target.closest('[data-role]');
      if (!roleSelect || !roleSelect.value) return;
      try {
        loading(true);
        await store.updateMembershipRole(roleSelect.dataset.role, roleSelect.value);
        toast('Rol actualizado', 'success');
      } catch (err) { toast(err.message, 'error'); }
      finally { loading(false); }
    };

    container.onclick = async (e) => {
      const removeAdmin = e.target.closest('[data-remove-platform-admin]');
      if (removeAdmin) {
        const email = removeAdmin.dataset.removePlatformAdmin;
        const ok = await confirmDialog('Quitar superadministrador', `${email} dejará de administrar toda la plataforma. ¿Continuar?`, 'Quitar acceso', true);
        if (!ok) return;
        try { loading(true); await store.removePlatformAdmin(email); toast('Superadministrador removido', 'success'); ctx.refresh(); }
        catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
        return;
      }

      const remove = e.target.closest('[data-remove-member]');
      if (remove) {
        const ok = await confirmDialog('Quitar acceso', 'El usuario dejará de ver este local. ¿Continuar?', 'Quitar acceso', true);
        if (!ok) return;
        try { loading(true); await store.removeMembership(remove.dataset.removeMember); toast('Acceso removido', 'success'); ctx.refresh(); }
        catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      }
    };

    $('#saveSettings').addEventListener('click', async () => {
      const form = $('#restaurantForm');
      const mobilePaymentEnabled = form.elements.mobilePaymentEnabled.checked;
      form.querySelectorAll('[data-mobile-payment]').forEach((input) => { input.required = mobilePaymentEnabled; });
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        loading(true);
        await store.updateRestaurant({
          name: data.name, slug: data.slug, phone: data.phone, email: data.email, address: data.address,
          currency: data.currency, taxRate: Number(data.taxRate), serviceCharge: Number(data.serviceCharge),
          logoUrl: data.logoUrl,
          settings: {
            ...(restaurant.settings || {}),
            qrRequireOpenTable: Boolean(form.elements.qrRequireOpenTable?.checked),
            mobilePayment: {
              enabled: mobilePaymentEnabled,
              bank: data.mobilePaymentBank || '',
              phone: data.mobilePaymentPhone || '',
              idNumber: data.mobilePaymentIdNumber || '',
              accountHolder: data.mobilePaymentAccountHolder || '',
            },
          },
        });
        toast('Ajustes guardados', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
      finally { loading(false); }
    });

    $('#planSelect')?.addEventListener('change', async (e) => {
      const select = e.target;
      const previous = currentPlan?.id || restaurant.plan;
      try {
        loading(true);
        await store.updatePlan(select.value);
        toast('Plan actualizado', 'success');
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error', 7000);
        if (select && previous) select.value = previous;
      }
      finally { loading(false); }
    });

    $('#addPlatformAdminBtn')?.addEventListener('click', async () => {
      const input = $('#newPlatformAdminEmail');
      const email = input.value.trim();
      if (!email || !input.checkValidity()) { input.focus(); toast('Escribe un correo válido', 'error'); return; }
      try {
        loading(true);
        await store.addPlatformAdmin(email);
        toast('Superadministrador agregado', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
      finally { loading(false); }
    });

    $('#newRestaurantBtn')?.addEventListener('click', () => {
      modal.open({
        title: 'Crear nuevo local',
        size: 'sm',
        body: `<form id="newRestaurantForm" class="form-grid">
          <div class="form-group full" style="margin:0"><label class="form-label">Nombre del local</label><input class="form-input plain" name="name" required placeholder="Restaurante Centro"></div>
          <div class="form-group full" style="margin:0"><label class="form-label">Slug</label><input class="form-input plain" name="slug" placeholder="restaurante-centro"><div class="form-hint">Se usa en la URL de la carta QR.</div></div>
          <div class="form-group full" style="margin:4px 0 0;padding:12px;border:1px solid var(--border-subtle);border-radius:10px">
            <label class="checkbox-line" style="margin-bottom:6px">
              <input type="checkbox" name="assignOwner" id="assignOwnerToggle">
              <span>Asignar un propietario con su propio correo (opcional)</span>
            </label>
            <div class="form-hint" style="margin:0 0 10px">Si lo dejas vacío, el local queda bajo tu misma cuenta y podrás cambiar entre locales desde el selector.</div>
            <div id="ownerFieldsWrap" class="form-grid" style="gap:10px">
              <div class="form-group full" style="margin:0"><label class="form-label">Nombre del propietario</label><input class="form-input plain" name="ownerName" required placeholder="María Pérez"></div>
              <div class="form-group full" style="margin:0"><label class="form-label">Correo del propietario</label><input class="form-input plain" name="ownerEmail" type="email" required placeholder="dueno@otrorestaurante.com"></div>
              <div class="form-group full" style="margin:0"><label class="form-label">Contraseña temporal</label><input class="form-input plain" name="ownerPassword" type="password" minlength="12" maxlength="200" required><div class="form-hint">Mínimo 12 caracteres.</div></div>
            </div>
          </div>
        </form>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="saveRestaurant">Crear local</button>`,
      });
      const toggle = $('#assignOwnerToggle');
      const ownerWrap = $('#ownerFieldsWrap');
      const syncOwnerFields = () => {
        const enabled = Boolean(toggle?.checked);
        if (ownerWrap) ownerWrap.hidden = !enabled;
        ownerWrap?.querySelectorAll('input').forEach((input) => { input.required = enabled; });
      };
      toggle?.addEventListener('change', syncOwnerFields);
      syncOwnerFields();

      $('#saveRestaurant').addEventListener('click', async () => {
        const form = $('#newRestaurantForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        const assignOwner = Boolean(form.elements.assignOwner?.checked);
        let created = null;
        try {
          loading(true);
          created = await store.createRestaurant(data.name, data.slug);
          if (assignOwner) {
            await store.inviteUser({
              email: data.ownerEmail.trim(),
              password: data.ownerPassword,
              fullName: data.ownerName.trim(),
              role: 'owner',
              restaurantId: created.id,
            });
          }
          modal.close();
          toast(assignOwner ? 'Local y propietario creados' : 'Local creado', 'success');
          ctx.navigate('users');
        } catch (err) {
          if (created) {
            modal.close();
            toast(`Local "${created.name}" creado, pero falló el propietario: ${err.message}`, 'error', 7000);
            ctx.navigate('users');
          } else {
            toast(err.message, 'error');
          }
        } finally { loading(false); }
      });
    });

    $('#deleteRestaurantBtn')?.addEventListener('click', () => {
      const name = restaurant.name;
      modal.open({
        title: 'Eliminar local',
        size: 'sm',
        body: `<p class="confirm-text">Se eliminarán <strong>${escapeHtml(name)}</strong>, su carta, mesas, pedidos, equipo y suscripción. Esta acción no se puede deshacer.</p>
          <div class="form-group" style="margin-top:12px">
            <label class="form-label">Escribe el nombre exacto para confirmar</label>
            <input class="form-input plain" id="deleteRestaurantConfirm" autocomplete="off" placeholder="${escapeHtml(name)}">
          </div>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-danger" id="confirmDeleteRestaurant">Eliminar definitivamente</button>`,
      });
      $('#confirmDeleteRestaurant').addEventListener('click', async () => {
        const typed = $('#deleteRestaurantConfirm').value.trim();
        if (typed !== name) { toast('El nombre no coincide', 'error'); return; }
        try {
          loading(true);
          await store.deleteRestaurant(restaurant.id);
          modal.close();
          toast(`Local "${name}" eliminado`, 'success');
          ctx.navigate('dashboard');
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    });

    return () => {};
  },
};
