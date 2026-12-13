import { store } from '../store.js';
import {
  $, $$, escapeHtml, money, pageHeader, toast, loading, modal, confirmDialog,
  emptyState, statusLabel,
} from '../ui.js';

function splitList(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

export default {
  async render(container, ctx) {
    const restaurant = store.getRestaurant();
    const currency = restaurant?.currency || 'USD';
    const caps = await store.getCapabilities().catch(() => ({ features: [] }));
    const can4d = (caps.features || []).includes('menu_4d');
    const canVideo = (caps.features || []).includes('product_video');
    const [products, categories] = await Promise.all([store.getProducts(), store.getCategories()]);
    let category = 'all';
    let query = '';

    const renderGrid = () => {
      const filtered = products.filter((p) => {
        const okCat = category === 'all' || p.categoryId === category;
        const okQuery = !query || p.name.toLowerCase().includes(query) || (p.description || '').toLowerCase().includes(query);
        return okCat && okQuery;
      });
      $('#menuGrid').innerHTML = filtered.length ? filtered.map((p) => `
        <div class="menu-card" data-product="${p.id}">
          <div style="position:relative">
            <img class="menu-card-img" src="${escapeHtml(p.imageUrl || '/public/img/logo.svg')}" alt="${escapeHtml(p.name)}">
            ${p.modelUrl ? '<span class="product-3d-badge">4D</span>' : ''}
          </div>
          <div class="menu-card-body">
            <div class="menu-card-title">${escapeHtml(p.name)}</div>
            <div class="menu-card-desc">${escapeHtml(p.description || 'Sin descripción')}</div>
            <div class="product-flags">
              <span class="mini-tag">${escapeHtml(p.categoryName || 'Sin categoría')}</span>
              ${p.isFeatured ? '<span class="mini-tag orange">Destacado</span>' : ''}
              ${p.isAvailable ? '<span class="mini-tag green">Disponible</span>' : '<span class="mini-tag" style="color:var(--color-red)">Pausado</span>'}
              ${p.prepTime ? `<span class="mini-tag blue">${p.prepTime} min</span>` : ''}
            </div>
            <div class="menu-card-footer" style="margin-top:10px">
              <span class="menu-card-price">${money(p.price, currency)}</span>
              <div class="menu-card-actions">
                <button class="icon-action-btn" data-edit="${p.id}" title="Editar">✎</button>
                <button class="icon-action-btn" data-toggle="${p.id}" title="${p.isAvailable ? 'Pausar' : 'Activar'}">${p.isAvailable ? '⏸' : '▶'}</button>
                <button class="icon-action-btn" data-delete="${p.id}" title="Eliminar" style="color:var(--color-red)">🗑</button>
              </div>
            </div>
          </div>
        </div>`).join('') : emptyState('🍽️', 'Sin productos', 'Crea tu primer plato o cambia el filtro.');
    };

    const showCategories = () => {
      const body = `
        <div id="catList">
          ${categories.length ? categories.map((c) => `<div class="settings-row">
            <span class="label">${escapeHtml(c.icon || '🍽️')} ${escapeHtml(c.name)}</span>
            <button class="btn btn-danger btn-sm" data-del-cat="${c.id}">Eliminar</button>
          </div>`).join('') : '<p class="text-muted">Sin categorías.</p>'}
        </div>
        <form id="catForm" class="form-grid" style="margin-top:18px">
          <div class="form-group" style="margin:0"><label class="form-label">Nombre</label><input class="form-input plain" name="name" placeholder="Ej. Sushi" required></div>
          <div class="form-group" style="margin:0"><label class="form-label">Icono</label><input class="form-input plain" name="icon" placeholder="🍣" maxlength="4"></div>
        </form>`;
      const overlay = modal.open({
        title: 'Categorías de la carta', body, size: 'md',
        footer: `<button class="btn btn-secondary" data-modal-close>Cerrar</button><button class="btn btn-primary" id="addCat">Agregar categoría</button>`,
      });
      overlay.querySelectorAll('[data-del-cat]').forEach((btn) => btn.addEventListener('click', async () => {
        const ok = await confirmDialog('Eliminar categoría', 'Los productos quedarán sin categoría. ¿Continuar?', 'Eliminar', true);
        if (!ok) return;
        try {
          await store.deleteCategory(btn.dataset.delCat);
          toast('Categoría eliminada', 'success');
          modal.close(); ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
      }));
      $('#addCat').addEventListener('click', async () => {
        const form = $('#catForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        try {
          await store.createCategory(data);
          toast('Categoría creada', 'success');
          modal.close(); ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
      });
    };

    const openProduct = (product = null) => {
      const p = product || {};
      const body = `
        <form id="productForm">
          <div class="form-grid">
            <div class="form-group" style="margin:0"><label class="form-label">Nombre del plato *</label><input class="form-input plain" name="name" value="${escapeHtml(p.name || '')}" required></div>
            <div class="form-group" style="margin:0"><label class="form-label">Categoría</label>
              <select class="form-select" name="categoryId">
                <option value="">Sin categoría</option>
                ${categories.map((c) => `<option value="${c.id}" ${p.categoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0"><label class="form-label">Precio *</label><input class="form-input plain" name="price" type="number" min="0" step="0.01" value="${p.price ?? ''}" required></div>
            <div class="form-group" style="margin:0"><label class="form-label">Costo</label><input class="form-input plain" name="cost" type="number" min="0" step="0.01" value="${p.cost ?? 0}"></div>
            <div class="form-group" style="margin:0"><label class="form-label">Tiempo de preparación (min)</label><input class="form-input plain" name="prepTime" type="number" min="0" value="${p.prepTime ?? 15}"></div>
            <div class="form-group" style="margin:0"><label class="form-label">Orden</label><input class="form-input plain" name="sortOrder" type="number" value="${p.sortOrder ?? 99}"></div>
            <div class="form-group full" style="margin:0"><label class="form-label">Descripción</label><textarea class="form-textarea" name="description">${escapeHtml(p.description || '')}</textarea></div>
            <div class="form-group full" style="margin:0">
              <label class="form-label">Imagen</label>
              <input class="form-input plain" name="imageUrl" id="productImageUrl" value="${escapeHtml(p.imageUrl || '')}" placeholder="https://… o public/img/plato.svg">
              <input type="file" id="productImageFile" accept="image/png,image/jpeg,image/webp" class="mt-1" style="font-size:.78rem;color:var(--text-muted)">
              <img id="productImagePreview" class="image-preview mt-1" src="${escapeHtml(p.imageUrl || '/public/img/logo.svg')}" alt="Vista previa">
            </div>
            ${can4d
              ? `<div class="form-group" style="margin:0"><label class="form-label">Modelo 3D / 4D (.glb)</label><input class="form-input plain" name="modelUrl" value="${escapeHtml(p.modelUrl || '')}" placeholder="https://…/modelo.glb"><input type="file" id="productModelFile" accept=".glb,.gltf" class="mt-1" style="font-size:.78rem;color:var(--text-muted)"><div class="form-hint">Sube el modelo o pega una URL. El cliente verá “Ver en 4D”.</div></div>`
              : `<div class="form-group" style="margin:0"><label class="form-label">Modelo 3D / 4D (.glb)</label><div class="form-hint">La carta 4D está disponible en el plan Pro. <a href="#users">Ver planes</a>.</div><input type="hidden" name="modelUrl" value="${escapeHtml(p.modelUrl || '')}"></div>`}
            ${canVideo
              ? `<div class="form-group" style="margin:0"><label class="form-label">Video del plato (opcional)</label><input class="form-input plain" id="productVideoUrl" name="videoUrl" value="${escapeHtml(p.videoUrl || '')}" placeholder="https://…/video.mp4"><input type="file" id="productVideoFile" accept="video/mp4,video/webm" class="mt-1" style="font-size:.78rem;color:var(--text-muted)"><video id="productVideoPreview" style="width:100%;max-height:160px;border-radius:10px;margin-top:8px;background:#000" controls muted playsinline ${p.videoUrl ? `src="${escapeHtml(p.videoUrl)}"` : 'hidden'}></video><div class="form-hint">MP4 o WebM, máx 50 MB. Se muestra en la carta del cliente.</div></div>`
              : `<div class="form-group" style="margin:0"><label class="form-label">Video del plato</label><div class="form-hint">El video de platos está disponible en el plan Pro. <a href="#users">Ver planes</a>.</div><input type="hidden" name="videoUrl" value="${escapeHtml(p.videoUrl || '')}"></div>`}
            <div class="form-group" style="margin:0"><label class="form-label">Ingredientes (separados por coma)</label><input class="form-input plain" name="ingredients" value="${escapeHtml((p.ingredients || []).join(', '))}"></div>
            <div class="form-group" style="margin:0"><label class="form-label">Alérgenos (separados por coma)</label><input class="form-input plain" name="allergens" value="${escapeHtml((p.allergens || []).join(', '))}"></div>
            <div class="form-group" style="margin:0"><label class="form-label">Etiquetas</label><input class="form-input plain" name="tags" value="${escapeHtml((p.tags || []).join(', '))}" placeholder="popular, vegetariana"></div>
            <div class="form-group" style="margin:0;display:flex;align-items:flex-end;gap:18px">
              <label class="checkbox-line"><input type="checkbox" name="isAvailable" ${p.isAvailable !== false ? 'checked' : ''}> Disponible</label>
              <label class="checkbox-line"><input type="checkbox" name="isFeatured" ${p.isFeatured ? 'checked' : ''}> Destacado</label>
            </div>
          </div>
        </form>`;
      const overlay = modal.open({
        title: product ? 'Editar plato' : 'Nuevo plato',
        body,
        size: 'lg',
        footer: `<button class="btn btn-secondary" data-modal-close>Cancelar</button><button class="btn btn-primary" id="saveProduct">${product ? 'Guardar cambios' : 'Crear plato'}</button>`,
      });

      const imageInput = overlay.querySelector('#productImageUrl');
      const preview = overlay.querySelector('#productImagePreview');
      imageInput.addEventListener('input', () => { preview.src = imageInput.value || '/public/img/logo.svg'; });
      overlay.querySelector('#productImageFile').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const MAX = 5 * 1024 * 1024;
        const allowed = ['image/png', 'image/jpeg', 'image/webp'];
        if (!allowed.includes(file.type)) { toast('Tipo no permitido: PNG, JPEG o WebP', 'error'); e.target.value = ''; return; }
        if (file.size > MAX) { toast('Archivo demasiado grande (máx 5 MB)', 'error'); e.target.value = ''; return; }
        try {
          loading(true);
          const url = await store.uploadProductImage(file);
          imageInput.value = url;
          preview.src = url;
          toast('Imagen subida', 'success');
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });

      overlay.querySelector('#productModelFile')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          loading(true);
          const url = await store.uploadProductModel(file);
          overlay.querySelector('input[name=modelUrl]').value = url;
          toast('Modelo 4D subido', 'success');
        } catch (err) { toast(err.message, 'error'); e.target.value = ''; }
        finally { loading(false); }
      });

      const videoUrlInput = overlay.querySelector('#productVideoUrl');
      const videoPreview = overlay.querySelector('#productVideoPreview');
      videoUrlInput?.addEventListener('input', () => {
        if (!videoPreview) return;
        videoPreview.src = videoUrlInput.value;
        videoPreview.hidden = !videoUrlInput.value;
      });
      overlay.querySelector('#productVideoFile')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          loading(true);
          const url = await store.uploadProductVideo(file);
          if (videoUrlInput) videoUrlInput.value = url;
          if (videoPreview) { videoPreview.src = url; videoPreview.hidden = false; }
          toast('Video subido', 'success');
        } catch (err) { toast(err.message, 'error'); e.target.value = ''; }
        finally { loading(false); }
      });

      $('#saveProduct').addEventListener('click', async () => {
        const form = $('#productForm');
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        const payload = {
          name: data.name,
          categoryId: data.categoryId || null,
          price: Number(data.price),
          cost: Number(data.cost || 0),
          prepTime: Number(data.prepTime || 15),
          sortOrder: Number(data.sortOrder || 99),
          description: data.description,
          imageUrl: data.imageUrl,
          modelUrl: data.modelUrl,
          videoUrl: data.videoUrl,
          ingredients: splitList(data.ingredients),
          allergens: splitList(data.allergens),
          tags: splitList(data.tags),
          isAvailable: data.isAvailable === 'on',
          isFeatured: data.isFeatured === 'on',
        };
        try {
          loading(true);
          if (product) await store.updateProduct(product.id, payload);
          else await store.createProduct(payload);
          modal.close();
          toast(product ? 'Plato actualizado' : 'Plato creado', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      });
    };

    container.innerHTML = `
      ${pageHeader('Carta del restaurante', 'Gestiona platos, precios, fotos y modelos 4D', `
        <button class="btn btn-secondary" id="categoriesBtn">Categorías</button>
        <button class="btn btn-primary" id="newProductBtn">+ Nuevo plato</button>
      `)}
      <div class="toolbar">
        <div class="search-box">
          <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-width="2" fill="none"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="menuSearch" placeholder="Buscar plato…">
        </div>
        <div class="pos-categories-pills" id="menuCategories" style="margin:0">
          <button class="category-pill active" data-cat="all">Todos</button>
          ${categories.map((c) => `<button class="category-pill" data-cat="${c.id}">${escapeHtml(c.icon || '')} ${escapeHtml(c.name)}</button>`).join('')}
        </div>
      </div>
      <div class="menu-grid" id="menuGrid"></div>
    `;

    renderGrid();

    $('#menuSearch').addEventListener('input', (e) => { query = e.target.value.toLowerCase().trim(); renderGrid(); });
    $('#menuCategories').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      category = btn.dataset.cat;
      $$('#menuCategories .category-pill').forEach((el) => el.classList.toggle('active', el === btn));
      renderGrid();
    });
    $('#newProductBtn').addEventListener('click', () => openProduct());
    $('#categoriesBtn').addEventListener('click', showCategories);

    container.onclick = async (e) => {
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-delete]');
      const toggle = e.target.closest('[data-toggle]');
      if (edit) {
        const p = products.find((x) => x.id === edit.dataset.edit);
        if (p) openProduct(p);
      } else if (del) {
        const p = products.find((x) => x.id === del.dataset.delete);
        if (!p) return;
        const ok = await confirmDialog('Eliminar plato', `¿Eliminar “${p.name}”? Esta acción no se puede deshacer.`, 'Eliminar', true);
        if (!ok) return;
        try {
          loading(true);
          await store.deleteProduct(p.id);
          toast('Plato eliminado', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      } else if (toggle) {
        const p = products.find((x) => x.id === toggle.dataset.toggle);
        if (!p) return;
        try {
          loading(true);
          await store.updateProduct(p.id, { ...p, isAvailable: !p.isAvailable });
          toast(p.isAvailable ? 'Plato pausado' : 'Plato activado', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
        finally { loading(false); }
      }
    };

    return () => {};
  },
};
