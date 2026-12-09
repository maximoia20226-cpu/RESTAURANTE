import { CONFIG } from './config.js';

const SOUND_KEY = 'rp_notification_sound';
const previousPreference = localStorage.getItem(SOUND_KEY) ?? localStorage.getItem('rp_kitchen_sound');
let soundEnabled = previousPreference !== '0';
let audioContext = null;
const VIBRATION_PATTERN = [250, 100, 250, 100, 450];

function decodeApplicationServerKey(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

export async function activatePushNotifications(store) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Este navegador no admite notificaciones push. Prueba con Chrome o instala la app desde el navegador.');
  }
  if (!CONFIG.notificationVapidPublicKey) {
    throw new Error('Las notificaciones del teléfono todavía no están configuradas.');
  }
  if (Notification.permission === 'denied') {
    throw new Error('Las notificaciones están bloqueadas. Actívalas en los ajustes del navegador o del teléfono.');
  }

  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('No se concedió permiso para mostrar notificaciones.');

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription()
    || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(CONFIG.notificationVapidPublicKey),
    });
  let endpoint;
  try {
    endpoint = new URL(subscription.endpoint);
  } catch {
    throw new Error('El navegador devolvió una dirección de notificación inválida.');
  }
  const allowedHosts = [
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    'web.push.apple.com',
  ];
  if (endpoint.protocol !== 'https:' || endpoint.port
    || (!allowedHosts.includes(endpoint.hostname) && !endpoint.hostname.endsWith('.notify.windows.com'))) {
    throw new Error('El navegador devolvió un servidor de notificaciones no admitido.');
  }
  await store.savePushSubscription(subscription);
  return subscription;
}

export function vibrateNotification() {
  if (typeof navigator.vibrate !== 'function') return false;
  return navigator.vibrate(VIBRATION_PATTERN);
}

function getAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext) {
    try {
      audioContext = new AudioContextClass();
    } catch (error) {
      console.warn('No se pudo iniciar el audio de notificaciones', error);
      return null;
    }
  }
  return audioContext;
}

function unlockAudio() {
  const context = getAudioContext();
  if (context?.state === 'suspended') {
    context.resume().catch((error) => console.warn('No se pudo habilitar el audio', error));
  }
}

document.addEventListener('pointerdown', unlockAudio, { once: true });
document.addEventListener('keydown', unlockAudio, { once: true });
window.addEventListener('storage', (event) => {
  if (event.key === SOUND_KEY) soundEnabled = event.newValue !== '0';
});

export function shouldPlayStaffNotification(event, detail, role) {
  if (role !== 'kitchen' && role !== 'waiter') return false;

  if (event === 'order') {
    return detail.order?.status === 'pending'
      && (detail.order.kitchenStatus || detail.order.status) === 'pending';
  }
  if (event === 'call') return detail.call?.status === 'pending';
  if (event !== 'realtime') return false;

  const { table, payload } = detail;
  if (table === 'orders') return payload.eventType === 'INSERT';
  if (table !== 'waiter_calls') return false;

  const call = payload.new || {};
  if (call.status !== 'pending') return false;
  if (payload.eventType === 'INSERT') return true;
  return payload.eventType === 'UPDATE'
    && String(call.reason || '').toLowerCase() === 'cuenta'
    && String(payload.old?.reason || '').toLowerCase() !== 'cuenta';
}

export function isNotificationSoundEnabled() {
  return soundEnabled;
}

export function toggleNotificationSound() {
  soundEnabled = !soundEnabled;
  localStorage.setItem(SOUND_KEY, soundEnabled ? '1' : '0');
  if (soundEnabled) playNotificationSound();
  return soundEnabled;
}

export function playNotificationSound() {
  if (!soundEnabled) return;
  const context = getAudioContext();
  if (!context) {
    console.warn('Este navegador no admite audio de notificaciones');
    return;
  }

  const play = () => {
    if (!soundEnabled) return;
    try {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime;
      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(740, start);
      oscillator.frequency.setValueAtTime(988, start + 0.18);
      oscillator.frequency.setValueAtTime(740, start + 0.36);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(1, start + 0.015);
      gain.gain.setValueAtTime(1, start + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      gain.gain.setValueAtTime(0.0001, start + 0.18);
      gain.gain.exponentialRampToValueAtTime(1, start + 0.195);
      gain.gain.setValueAtTime(1, start + 0.27);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      gain.gain.setValueAtTime(0.0001, start + 0.36);
      gain.gain.exponentialRampToValueAtTime(1, start + 0.375);
      gain.gain.setValueAtTime(1, start + 0.44);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.47);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(start + 0.49);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    } catch (error) {
      console.warn('No se pudo reproducir el sonido de notificación', error);
    }
  };

  if (context.state === 'running') {
    play();
  } else {
    context.resume().then(play).catch((error) => console.warn('No se pudo habilitar el audio', error));
  }
}
