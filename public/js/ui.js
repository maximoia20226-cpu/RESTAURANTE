export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function money(value, currency = 'USD') {
  const n = Number(value || 0);
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}

export function number(value, digits = 0) {
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(Number(value || 0));
}

export function formatDate(value, withTime = false) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('es-ES', {
    day: '2-digit', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export function formatTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(value) {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'ahora';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

export function elapsed(value) {
  if (!value) return '00:00';
  const diff = Math.max(0, Date.now() - new Date(value).getTime());
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  if (mins >= 60) return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function debounce(fn, wait = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function statusLabel(status) {
  const labels = {
    pending: 'Pendiente', confirmed: 'Confirmado', preparing: 'En preparación', ready: 'Listo',
    served: 'Servido', completed: 'Completado', cancelled: 'Cancelado',
    unpaid: 'Sin pagar', partial: 'Pago parcial', paid: 'Pagado', refunded: 'Reembolsado',
    available: 'Disponible', occupied: 'Ocupada', reserved: 'Reservada', cleaning: 'Limpiando',
    low: 'Bajo stock', out: 'Agotado', normal: 'Normal',
    attending: 'Atendiendo', resolved: 'Resuelto', received: 'Recibida',
    active: 'Activo', trialing: 'Prueba', past_due: 'Vencido', cancelled_sub: 'Cancelado',
  };
  return labels[status] || status || '—';
}

export function statusClass(status) {
  const map = {
    pending: 'badge-orange', preparing: 'badge-blue', ready: 'badge-green', served: 'badge-blue',
    completed: 'badge-green', cancelled: 'badge-red', unpaid: 'badge-orange', partial: 'badge-orange',
    paid: 'badge-green', refunded: 'badge-red', available: 'badge-green', occupied: 'badge-orange',
    reserved: 'badge-blue', cleaning: 'badge-blue', low: 'badge-red', out: 'badge-red', normal: 'badge-green',
    attending: 'badge-blue', resolved: 'badge-green', received: 'badge-green', active: 'badge-green',
    trialing: 'badge-blue', past_due: 'badge-red',
  };
  return map[status] || 'badge-blue';
}

export function roleLabel(role) {
  return { owner: 'Propietario', admin: 'Administrador', waiter: 'Mesero', cashier: 'Cajero', kitchen: 'Cocina' }[role] || role;
}

export function stars(rating, size = '1rem') {
  const n = Math.round(Number(rating || 0));
  return `<span class="stars" style="font-size:${size}" aria-label="${n} de 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
}

export function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'RP';
}

export function emptyState(icon, title, text = '', action = '') {
  return `<div class="empty-state">
    <div class="empty-icon">${icon}</div>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(text)}</p>
    ${action}
  </div>`;
}

export function planUpsell(title, text = '', requiredPlan = 'Pro') {
  return `<div class="settings-card" style="max-width:560px;margin:24px auto;text-align:center">
    <div style="font-size:2.2rem">🔒</div>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(text)}</p>
    <p class="form-hint">Disponible en el plan ${escapeHtml(requiredPlan)}.</p>
    <a class="btn btn-primary" href="#users">Ver planes</a>
  </div>`;
}

export function pageHeader(title, subtitle = '', actions = '') {
  return `<div class="page-header">
    <div>
      <h1 class="page-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
    </div>
    <div class="page-header-actions">${actions}</div>
  </div>`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    return true;
  }
}

export function downloadCsv(filename, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export function loading(show) {
  const el = document.getElementById('globalLoader');
  if (el) el.hidden = !show;
}

export function toast(message, type = 'info', timeout = 3800) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span class="toast-icon">${type === 'success' ? '✓' : type === 'error' ? '!' : 'i'}</span><span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(100%)';
    el.style.transition = 'all .25s ease';
    setTimeout(() => el.remove(), 280);
  }, timeout);
}

/* ============================================================
   MODALES
   ============================================================ */
export const modal = {
  open({ title, body, footer = '', size = 'md', onOpen = null, closable = true }) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `<div class="modal-overlay active" id="appModal">
      <div class="modal-content modal-${size}" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(title)}</h2>
          ${closable ? '<button class="modal-close" data-modal-close aria-label="Cerrar">×</button>' : ''}
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
      </div>
    </div>`;
    const overlay = document.getElementById('appModal');
    const close = () => modal.close();
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && closable) close();
      if (e.target.closest('[data-modal-close]')) close();
    });
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape' && closable) { close(); document.removeEventListener('keydown', onKey); }
    });
    setTimeout(() => overlay.querySelector('input,select,textarea,button')?.focus(), 50);
    if (onOpen) onOpen(overlay);
    return overlay;
  },

  close() {
    const root = document.getElementById('modalRoot');
    if (root) root.innerHTML = '';
  },
};

export function confirmDialog(title, message, confirmText = 'Confirmar', danger = false) {
  return new Promise((resolve) => {
    const overlay = modal.open({
      title,
      size: 'sm',
      body: `<p class="confirm-text">${escapeHtml(message)}</p>`,
      footer: `<button class="btn btn-secondary" data-cancel>Cancelar</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${escapeHtml(confirmText)}</button>`,
    });
    overlay.querySelector('[data-cancel]').onclick = () => { modal.close(); resolve(false); };
    overlay.querySelector('[data-confirm]').onclick = () => { modal.close(); resolve(true); };
  });
}

export function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}
