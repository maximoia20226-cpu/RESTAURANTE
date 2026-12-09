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
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, context.currentTime);
      oscillator.frequency.setValueAtTime(1180, context.currentTime + 0.15);
      gain.gain.setValueAtTime(0.001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.62, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.52);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.56);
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
