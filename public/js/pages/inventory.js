import { store } from '../store.js';
import {
  $, $$, escapeHtml, money, pageHeader, toast, loading, modal, confirmDialog,
  emptyState, statusLabel, statusClass,
} from '../ui.js';

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const items = await store.getInventory();
    let query = '';
    let onlyLow = false;

    const renderTable = () => {
      const visible = items.filter((i) => {
        const okQ = !query || i.name.toLowerCase().includes(query);
        const okLow = !onlyLow || i.status === 'low' || i.status === 'out';
        return okQ && okLow;
      });
      $('#inventoryBody').innerHTML = visible.length ? visible.map((i) => `
        <tr>
          <td style="font-weight:600;color:#fff">${escapeHtml(i.name)}</td>
          <td><span class="stock-number ${i.status}">${i.stock}</span> ${escapeHtml(i.unit)}</td>
          <td>${i.minStock} ${escapeHtml(i.unit)}</td>
          <td>${money(i.cost, currency)}</td>
          <td>${money(Number(i.stock) * Number(i.cost || 0), currency)}</td>
          <td><span class="badge ${statusClass(i.status)}">${statusLabel(i.status)}</span></td>
          <td style="text-align:right">
            <button class="btn btn-secondary btn-sm" data-adjust="${i.id}">Ajustar</button>
            <button class="btn btn-secondary btn-sm" data-edit="${i.id}">Editar</button>
            <button class="btn btn-danger btn-sm" data-delete="${i.id}">×</button>
          </td>
        </tr>`).join('') : `<tr><td colspan="7">${emptyState('📦', 'Sin ingredientes', 'Agrega el primer ingrediente al inventario.')}</td></tr>`;
    };

    const openItem = (item = null) => {
      const i = item || {};
      modal.open({
        title: item ? 'Editar ingrediente' : 'Nuevo ingrediente',
        size: 'sm',
        body: `<form id="itemForm" class="form-grid">
          <div class="form-group full" style="margin:0"><label class="form-label">Nombre *</label><input class="form-input plain" name="name" value="${escapeHtml(i.name || '')}" required></div>
          <div class="form-group" style="margin:0"><label class="form-label">Stock actual</label><input class="form-input plain" name="stock" type="number" step="0.001" value="${i.stock ?? 0}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Stock mínimo</label><input class="form-input plain" name="minStock" type="number" step="0.001" value="${i.minStock ?? 0}"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Unidad</label><input class="form-input plain" name="unit" value="${escapeHtml(i.unit || 'unidad')}" placeholder="kg, litros, unidades"></div>
          <div class="form-group" style="margin:0"><label class="form-label">Costo unitario</label><input class="form-input plain" name="cost" type="number" step="0.01" value="${i.cost ?? 0}"></div>
        </form>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="saveItem">${item ? 'Guardar' : 'Crear'}</button>`,
      });
      $('#saveItem').addEventListener('click', async () => {
        const form = $('#itemForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        const payload = { name: data.name, stock: Number(data.stock), minStock: Number(data.minStock), unit: data.unit, cost: Number(data.cost) };
        try {
          loading(true);
          if (item) await store.updateInventoryItem(item.id, payload);
          else await store.createInventoryItem(payload);
          modal.close(); toast(item ? 'Ingrediente actualizado' : 'Ingrediente creado', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    };

    const openAdjust = (item) => {
      modal.open({
        title: `Ajustar stock · ${item.name}`,
        size: 'sm',
        body: `<p class="confirm-text">Stock actual: <strong>${item.stock} ${escapeHtml(item.unit)}</strong></p>
          <form id="adjustForm">
            <div class="form-group"><label class="form-label">Movimiento</label>
              <select class="form-select" name="sign"><option value="1">Entrada (+)</option><option value="-1">Salida (−)</option></select>
            </div>
            <div class="form-group"><label class="form-label">Cantidad</label><input class="form-input plain" name="quantity" type="number" min="0.001" step="0.001" required></div>
            <div class="form-group"><label class="form-label">Motivo</label><input class="form-input plain" name="reason" placeholder="Compra, merma, consumo…" value="Ajuste manual"></div>
          </form>`,
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="saveAdjust">Aplicar ajuste</button>`,
      });
      $('#saveAdjust').addEventListener('click', async () => {
        const form = $('#adjustForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        const delta = Number(data.sign) * Number(data.quantity);
        try {
          loading(true);
          await store.adjustStock(item.id, delta, data.reason || 'Ajuste manual');
          modal.close(); toast('Stock actualizado', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    };

    const totalValue = items.reduce((s, i) => s + Number(i.stock) * Number(i.cost || 0), 0);
    const low = items.filter((i) => i.status === 'low' || i.status === 'out').length;

    container.innerHTML = `
      ${pageHeader('Inventario de ingredientes', 'Controla existencias y costos', `
        <button class="btn btn-primary" id="newItemBtn">+ Nuevo ingrediente</button>
      `)}
      <div class="tables-summary">
        <div class="summary-chip"><span>Ingredientes</span><strong>${items.length}</strong></div>
        <div class="summary-chip"><span>Bajo stock</span><strong style="color:var(--color-orange)">${low}</strong></div>
        <div class="summary-chip"><span>Agotados</span><strong style="color:var(--color-red)">${items.filter((i) => i.status === 'out').length}</strong></div>
        <div class="summary-chip"><span>Valor del inventario</span><strong>${money(totalValue, currency)}</strong></div>
      </div>
      <div class="toolbar">
        <div class="search-box">
          <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-width="2" fill="none"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="invSearch" placeholder="Buscar ingrediente…">
        </div>
        <label class="checkbox-line"><input type="checkbox" id="onlyLow"> Solo bajo stock</label>
      </div>
      <div class="data-table-card table-responsive">
        <table class="data-table">
          <thead><tr><th>Ingrediente</th><th>Stock</th><th>Mínimo</th><th>Costo</th><th>Valor</th><th>Estado</th><th style="text-align:right">Acciones</th></tr></thead>
          <tbody id="inventoryBody"></tbody>
        </table>
      </div>
    `;

    renderTable();

    $('#invSearch').addEventListener('input', (e) => { query = e.target.value.toLowerCase().trim(); renderTable(); });
    $('#onlyLow').addEventListener('change', (e) => { onlyLow = e.target.checked; renderTable(); });
    $('#newItemBtn').addEventListener('click', () => openItem());

    container.onclick = async (e) => {
      const adjust = e.target.closest('[data-adjust]');
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-delete]');
      const item = adjust ? items.find((i) => i.id === adjust.dataset.adjust) : edit ? items.find((i) => i.id === edit.dataset.edit) : null;
      if (adjust && item) openAdjust(item);
      else if (edit && item) openItem(item);
      else if (del) {
        const it = items.find((i) => i.id === del.dataset.delete);
        if (!it) return;
        const ok = await confirmDialog('Eliminar ingrediente', `¿Eliminar “${it.name}” del inventario?`, 'Eliminar', true);
        if (!ok) return;
        try {
          loading(true); await store.deleteInventoryItem(it.id); toast('Ingrediente eliminado', 'success'); ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      }
    };

    return () => {};
  },
};
