import { store } from './store.js';

const form = document.querySelector('#resetForm');
const info = document.querySelector('#resetInfo');
const errorBox = document.querySelector('#resetError');
const successBox = document.querySelector('#resetSuccess');
const btn = document.querySelector('#resetBtn');
const newPassword = document.querySelector('#newPassword');
const confirmPassword = document.querySelector('#confirmPassword');

const params = new URLSearchParams(location.search);
const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
const errorDescription = params.get('error_description') || hashParams.get('error_description');

function show(box, message) {
  if (!box) return;
  box.hidden = !message;
  box.textContent = message || '';
}

async function main() {
  try {
    await store.init();
  } catch (err) {
    console.warn(err);
  }

  if (store.isDemo()) {
    show(info, 'Modo demo no tiene recuperación por correo. En producción usa Supabase Auth.');
  } else if (errorDescription) {
    show(errorBox, `El enlace no es válido o expiró: ${errorDescription}`);
  } else {
    show(info, 'Introduce una nueva contraseña. Si el enlace expiró, vuelve a pedir recuperación.');
  }
}

main();

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  show(errorBox, '');
  show(successBox, '');

  const pwd = newPassword.value;
  const confirm = confirmPassword.value;

  if (pwd.length < 12 || pwd.length > 200) { show(errorBox, 'Contraseña: entre 12 y 200 caracteres.'); return; }
  if (pwd !== confirm) { show(errorBox, 'Las contraseñas no coinciden.'); return; }

  if (btn) { btn.disabled = true; btn.textContent = 'Cambiando…'; }
  try {
    await store.updatePassword(pwd);
    show(successBox, 'Contraseña actualizada. Vuelve al panel.');
    form.reset();
  } catch (err) {
    show(errorBox, err.message || 'No se pudo actualizar la contraseña. El enlace puede haber expirado.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Cambiar contraseña'; }
  }
});
