// Aviso de consentimiento para almacenamiento no esencial.
// Hoy la app solo usa almacenamiento esencial (sesión, carrito, preferencias),
// así que la elección se guarda pero no se carga nada adicional en ningún caso.
(() => {
  const KEY = 'rp_consent_v1';
  try { if (localStorage.getItem(KEY) || !document.body) return; } catch { return; }
  const bar = document.createElement('div');
  bar.setAttribute('role', 'dialog');
  bar.setAttribute('aria-label', 'Aviso de cookies');
  bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;max-width:720px;margin:0 auto;'
    + 'background:#12151d;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:14px 16px;'
    + 'box-shadow:0 10px 30px rgba(0,0,0,.45);font-family:Inter,system-ui,sans-serif;color:#F4F6FB;'
    + 'font-size:.8rem;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  bar.innerHTML = '<span style="flex:1 1 240px;line-height:1.5">Usamos solo almacenamiento esencial (sesión, carrito y preferencias). No usamos cookies de publicidad. <a href="/legal.html#cookies" style="color:#f59e0b">Más información</a></span>'
    + '<button type="button" data-consent="rejected" style="border:1px solid rgba(255,255,255,.18);background:transparent;color:#F4F6FB;border-radius:10px;padding:8px 12px;font-size:.78rem;cursor:pointer">Rechazar no esenciales</button>'
    + '<button type="button" data-consent="accepted" style="border:0;background:#f59e0b;color:#111;font-weight:600;border-radius:10px;padding:8px 14px;font-size:.78rem;cursor:pointer">Aceptar</button>';
  document.body.appendChild(bar);
  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-consent]');
    if (!btn) return;
    try { localStorage.setItem(KEY, btn.dataset.consent); } catch { /* sin memoria */ }
    bar.remove();
  });
})();
