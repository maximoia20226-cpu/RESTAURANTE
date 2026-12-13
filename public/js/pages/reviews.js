import { store } from '../store.js';
import {
  $, $$, escapeHtml, pageHeader, stars, timeAgo, emptyState, confirmDialog,
  toast, loading, formatDate, planUpsell,
} from '../ui.js';

export default {
  async render(container, ctx) {
    const caps = await store.getCapabilities().catch(() => ({ features: [] }));
    if (!(caps.features || []).includes('reviews')) {
      container.innerHTML = `
        ${pageHeader('Reseñas de clientes', 'Lo que opinan de tu restaurante')}
        ${planUpsell('Reseñas disponibles en Pro', 'Recibe calificaciones y comentarios de tus clientes con el plan Pro.', 'Pro')}
      `;
      return;
    }
    const reviews = await store.getReviews();
    let filter = 'all';

    const render = () => {
      const visible = filter === 'all' ? reviews : reviews.filter((r) => r.rating === Number(filter));
      const avg = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
      const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: reviews.filter((r) => r.rating === n).length }));

      container.innerHTML = `
        ${pageHeader('Reseñas de clientes', 'Lo que opinan de tu restaurante', `
          <button class="btn btn-secondary" id="reviewsRefresh">↻ Actualizar</button>
        `)}
        <div class="rating-summary">
          <div style="text-align:center;min-width:120px">
            <div class="rating-big">${avg ? avg.toFixed(1) : '—'}</div>
            ${stars(avg, '1.15rem')}
            <div class="text-muted" style="font-size:.78rem;margin-top:6px">${reviews.length} reseñas</div>
          </div>
          <div class="rating-bars">
            ${dist.map((d) => `<div class="rating-bar"><span>${d.n} ★</span><div class="rating-bar-track"><div class="rating-bar-fill" style="width:${reviews.length ? d.count / reviews.length * 100 : 0}%"></div></div><span>${d.count}</span></div>`).join('')}
          </div>
        </div>

        <div class="toolbar">
          <div class="filter-pills">
            <button class="filter-pill ${filter === 'all' ? 'active' : ''}" data-filter="all">Todas</button>
            ${[5,4,3,2,1].map((n) => `<button class="filter-pill ${String(filter) === String(n) ? 'active' : ''}" data-filter="${n}">${n} ★</button>`).join('')}
          </div>
        </div>

        ${visible.length ? `<div class="review-list">
          ${visible.map((r) => `<div class="review-card">
            <div class="review-card-head">
              <div><strong>${escapeHtml(r.customerName || 'Cliente')}</strong><div class="text-muted" style="font-size:.72rem">${escapeHtml(r.table?.name || 'Sin mesa')}</div></div>
              <div style="text-align:right">${stars(r.rating, '.95rem')}<div class="text-muted" style="font-size:.68rem">${timeAgo(r.createdAt)}</div></div>
            </div>
            <p>${escapeHtml(r.comment || 'Sin comentario.')}</p>
            <footer>
              <span>${formatDate(r.createdAt, true)}</span>
              <button class="btn btn-danger btn-sm" data-delete="${r.id}">Eliminar</button>
            </footer>
          </div>`).join('')}
        </div>` : emptyState('⭐', 'Sin reseñas todavía', 'Cuando los clientes califiquen su pedido, aparecerán aquí.')}
      `;

      $$('[data-filter]').forEach((btn) => btn.addEventListener('click', () => { filter = btn.dataset.filter; render(); }));
      $('#reviewsRefresh').addEventListener('click', () => ctx.refresh());
    };

    render();

    container.onclick = async (e) => {
      const del = e.target.closest('[data-delete]');
      if (!del) return;
      const ok = await confirmDialog('Eliminar reseña', '¿Quieres eliminar esta reseña?', 'Eliminar', true);
      if (!ok) return;
      try {
        loading(true);
        await store.deleteReview(del.dataset.delete);
        toast('Reseña eliminada', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
      finally { loading(false); }
    };

    return () => {};
  },
};
