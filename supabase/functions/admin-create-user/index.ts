// Función autocontenida: el editor web de Supabase solo publica index.ts.
// Los helpers de ../_shared no viajan en ese despliegue, así que se incluyen aquí.
// Mantener en sincronía con supabase/functions/_shared/*.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// CORS restringido. Configura ALLOWED_ORIGINS="https://tu-dominio.vercel.app,http://localhost:8000" en Supabase secrets.
const STATIC_ALLOWED = [
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

function allowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS') || '';
  const env = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return env.length ? env : STATIC_ALLOWED;
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allow = allowedOrigins();
  // Además de ALLOWED_ORIGINS, acepta despliegues de Vercel y desarrollo local.
  const extra = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)
    || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  const allowOrigin = origin && (allow.includes(origin) || extra) ? origin : 'null';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, stripe-signature, x-csrf-token',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  };
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function handleOptions(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) });
  }
  return null;
}

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

function restUrl(path: string): string {
  return `${env('SUPABASE_URL')}/rest/v1/${path}`;
}

function serviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
    Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function restGet<T>(path: string): Promise<T> {
  const res = await fetch(restUrl(path), { headers: serviceHeaders() });
  if (!res.ok) throw new Error(`Supabase REST ${res.status}: ${await res.text()}`);
  return await res.json() as T;
}

async function restPost<T>(path: string, body: unknown, prefer = 'return=representation'): Promise<T> {
  const res = await fetch(restUrl(path), {
    method: 'POST',
    headers: serviceHeaders({ Prefer: prefer }),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase REST ${res.status}: ${text}`);
  if (!text) return undefined as T;
  try { return JSON.parse(text) as T; } catch { return undefined as T; }
}

type Membership = { role: string; active: boolean; restaurant_id?: string };

async function isPlatformAdminEmail(email?: string): Promise<boolean> {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return false;
  try {
    const rows = await restGet<{ email: string }[]>(
      `platform_admin_emails?email=eq.${encodeURIComponent(normalized)}&select=email`,
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

async function getCaller(token: string): Promise<{ id: string; email?: string } | null> {
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
    headers: {
      apikey: env('SUPABASE_ANON_KEY'),
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) return null;
  return await res.json();
}

async function findUserByEmail(email: string): Promise<{ id: string } | null> {
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/admin/users?page=1&per_page=1000`, {
    headers: {
      apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
    },
  });
  if (!res.ok) return null;
  const data = await res.json();
  const users = Array.isArray(data) ? data : data.users || [];
  return users.find((u: { email?: string }) => String(u.email || '').toLowerCase() === email.toLowerCase()) || null;
}

async function checkRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const allowed = await restPost<boolean>('rpc/check_rate_limit', {
    p_key: key, p_max: max, p_window_seconds: windowSeconds,
  }, 'return=representation');
  return allowed === true;
}

async function logSecurityEvent(event: string, restaurantId: string | null, actor: string | null, detail: Record<string, unknown> = {}) {
  await restPost('rpc/log_security_event', {
    p_event: event,
    p_restaurant_id: restaurantId,
    p_actor: actor,
    p_detail: detail,
  }, 'return=minimal').catch(() => {});
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405);

  try {
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) return json(req, { error: 'No autorizado' }, 401);

    const caller = await getCaller(token);
    if (!caller) return json(req, { error: 'Sesión inválida' }, 401);

    // Rate limit: 10 creaciones por hora por administrador.
    if (!(await checkRateLimit(`admin-create-user:${caller.id}`, 10, 3600))) {
      await logSecurityEvent('rate_limit_exceeded', null, caller.id, { function: 'admin-create-user' });
      return json(req, { error: 'Demasiadas solicitudes. Intenta más tarde.' }, 429);
    }

    const { email, password, fullName, role = 'waiter', restaurantId } = await req.json();
    if (!email || typeof email !== 'string' || !email.includes('@') || email.length > 254) {
      return json(req, { error: 'Email inválido' }, 400);
    }
    if (!password || typeof password !== 'string' || password.length < 12 || password.length > 200) {
      return json(req, { error: 'La contraseña debe tener entre 12 y 200 caracteres' }, 400);
    }
    if (!restaurantId || typeof restaurantId !== 'string') {
      return json(req, { error: 'Falta restaurantId' }, 400);
    }
    if (!['owner', 'admin', 'waiter', 'cashier', 'kitchen'].includes(role)) {
      return json(req, { error: 'Rol inválido' }, 400);
    }
    const isPlatformAdmin = await isPlatformAdminEmail(caller.email);
    const memberships = await restGet<Membership[]>(
      `memberships?restaurant_id=eq.${encodeURIComponent(restaurantId)}&user_id=eq.${encodeURIComponent(caller.id)}&active=eq.true&select=role,active`,
    );
    const membership = memberships[0];
    if (!isPlatformAdmin && (!membership || !['owner', 'admin'].includes(membership.role))) {
      await logSecurityEvent('unauthorized_admin_attempt', restaurantId, caller.id, { function: 'admin-create-user' });
      return json(req, { error: 'Solo el propietario o administrador puede crear usuarios' }, 403);
    }
    if ((role === 'owner' || role === 'admin') && !isPlatformAdmin && membership?.role !== 'owner') {
      // Solo un propietario o superadministrador puede crear otro propietario/admin.
      return json(req, { error: 'Solo el propietario puede crear administradores/propietarios' }, 403);
    }

    // Comprueba el límite del plan ANTES de crear la cuenta, para no dejar
    // usuarios de autenticación sin local si el plan ya está lleno.
    const planStatus = await restPost<{ maxUsers: number | null; users: number; canAdd: boolean }>(
      'rpc/plan_add_user_status', { p_restaurant_id: restaurantId }, 'return=representation',
    ).catch(() => null);
    if (planStatus && planStatus.canAdd === false) {
      return json(req, {
        error: `El plan de este local permite hasta ${planStatus.maxUsers} usuarios activos. Mejora el plan para agregar más.`,
      }, 403);
    }

    let user: { id: string } | null = null;
    let createdAuthUser = false;
    const createRes = await fetch(`${env('SUPABASE_URL')}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
        Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName || email.split('@')[0] },
      }),
    });

    if (createRes.ok) {
      user = await createRes.json();
      createdAuthUser = true;
    } else {
      const err = await createRes.text();
      if (err.toLowerCase().includes('already') || err.toLowerCase().includes('registered')) {
        user = await findUserByEmail(email);
      } else {
        return json(req, { error: 'No se pudo crear el usuario' }, 400);
      }
    }

    if (!user) return json(req, { error: 'No se pudo obtener el usuario' }, 500);

    const targetIsPlatformAdmin = await isPlatformAdminEmail(email);
    if (!targetIsPlatformAdmin) {
      const existingMemberships = await restGet<Membership[]>(
        `memberships?user_id=eq.${encodeURIComponent(user.id)}&active=eq.true&select=restaurant_id,role,active`,
      );
      if (existingMemberships.some((m) => m.restaurant_id && m.restaurant_id !== restaurantId)) {
        return json(req, { error: 'Cada usuario solo puede tener acceso a un local. Usa un correo distinto para cada restaurante.' }, 400);
      }
    }

    await restPost('profiles?on_conflict=id', {
      id: user.id,
      email,
      full_name: fullName || email.split('@')[0],
    }, 'resolution=merge-duplicates,return=representation');

    try {
      await restPost('memberships?on_conflict=restaurant_id,user_id', {
        restaurant_id: restaurantId,
        user_id: user.id,
        role,
        active: true,
      }, 'resolution=merge-duplicates,return=representation');
    } catch (membershipError) {
      // Si la cuenta se acaba de crear y no se pudo vincular al local,
      // se elimina para no dejar un usuario huérfano.
      if (createdAuthUser && user) {
        await fetch(`${env('SUPABASE_URL')}/auth/v1/admin/users/${user.id}`, {
          method: 'DELETE',
          headers: {
            apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
            Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
          },
        }).catch(() => {});
      }
      throw membershipError;
    }

    await logSecurityEvent('admin_created_user', restaurantId, caller.id, { created_user_id: user.id, role });

    return json(req, { id: user.id, email, role });
  } catch (error) {
    return json(req, { error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
