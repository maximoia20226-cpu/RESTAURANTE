import { CONFIG, isSupabaseConfigured } from './config.js';

let clientPromise = null;

/**
 * Carga supabase-js solo cuando hay credenciales reales.
 *
 * Nota de seguridad:
 * - CONFIG.supabaseAnonKey es la `anon key` pública; nunca `service_role`.
 * - service_role solo en Edge Functions (Deno).
 * - PKCE + JWT auto-refresh + sesión persistida por supabase-js.
 *   No es cookie HttpOnly; la seguridad real vive en RLS/Auth, no en ocultar la anon key.
 */
export async function getSupabase() {
  if (!isSupabaseConfigured()) return null;
  if (!clientPromise) {
    clientPromise = import('https://esm.sh/@supabase/supabase-js@2')
      .then(({ createClient }) => createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
          storageKey: 'restaurant-pro-auth',
        },
        realtime: { params: { eventsPerSecond: 10 } },
      }));
  }
  return clientPromise;
}
