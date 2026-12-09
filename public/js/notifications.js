const SOUND_KEY = 'rp_notification_sound';
const previousPreference = localStorage.getItem(SOUND_KEY) ?? localStorage.getItem('rp_kitchen_sound');
let soundEnabled = previousPreference !== '0';
let audioContext = null;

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
      oscillator.frequency.setValueAtTime(880, start);
      oscillator.frequency.setValueAtTime(1180, start + 0.28);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(1, start + 0.015);
      gain.gain.setValueAtTime(1, start + 0.17);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      gain.gain.setValueAtTime(0.0001, start + 0.28);
      gain.gain.exponentialRampToValueAtTime(1, start + 0.3);
      gain.gain.setValueAtTime(1, start + 0.45);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.48);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(start + 0.5);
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
