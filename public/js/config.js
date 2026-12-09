/**
 * Restaurant Pro V2 - Configuración pública
 *
 * Sin Node. En producción Supabase es obligatorio.
 * - supabaseAnonKey es la `anon key` PÚBLICA de Supabase; NO es `service_role`.
 * - `service_role`, Stripe secret y webhook secret SOLO viven en Supabase secrets/Edge Functions.
 * - La seguridad real está en RLS + RPC `security definer` + Auth + rate limiting.
 *
 * Producción: allowDemoMode=false. No usar `?demo=1` ni `rp_force_demo`.
 */
export const CONFIG = {
  supabaseUrl: 'https://eeswqbrjbihbulpkzwjk.supabase.co',
  supabaseAnonKey: 'sb_publishable_4W0g6FDNz2-F-d8FKUKcGQ_kPTejqPN',
  notificationVapidPublicKey: 'BNx-GQUrVnQYmQ1M7dA5D1HIKbJf__PwpYt7K6WrfYJpFdaT0Qv0gX8lGQl6hLqBq0ggB3y4dBizqOTHxiDfYwk',

  // Opcional. Stripe publishable key puede ser pública. STRIPE_SECRET_KEY NUNCA aquí.
  stripePublishableKey: '',

  // Restaurante por defecto de la carta pública.
  defaultSlug: 'demo',

  // SEGURIDAD: en producción dejar false. El modo demo usa localStorage y no protege contra XSS.
  allowDemoMode: false,

  brand: 'Restaurant Pro',
  version: '2.1.0-security',
  currency: 'USD',
  locale: 'es',
};

const PLACEHOLDERS = ['TU-PROYECTO', 'TU_ANON_KEY', 'tu-proyecto'];

export function isSupabaseConfigured() {
  return Boolean(
    CONFIG.supabaseUrl &&
    CONFIG.supabaseAnonKey &&
    !PLACEHOLDERS.some((p) => CONFIG.supabaseUrl.includes(p) || CONFIG.supabaseAnonKey.includes(p))
  );
}

export function isDemoForced() {
  if (!CONFIG.allowDemoMode) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('demo') === '1' || localStorage.getItem('rp_force_demo') === '1';
  } catch {
    return false;
  }
}

export function useDemoMode() {
  if (!CONFIG.allowDemoMode) return false;
  return !isSupabaseConfigured() || isDemoForced();
}

export function setDemoMode(force) {
  if (!CONFIG.allowDemoMode) return;
  try {
    if (force) localStorage.setItem('rp_force_demo', '1');
    else localStorage.removeItem('rp_force_demo');
  } catch { /* almacenamiento no disponible */ }
}
