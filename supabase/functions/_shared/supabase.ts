export function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

export function restUrl(path: string): string {
  return `${env('SUPABASE_URL')}/rest/v1/${path}`;
}

export function serviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
    Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function restGet<T>(path: string): Promise<T> {
  const res = await fetch(restUrl(path), { headers: serviceHeaders() });
  if (!res.ok) throw new Error(`Supabase REST ${res.status}: ${await res.text()}`);
  return await res.json() as T;
}

export async function restPost<T>(path: string, body: unknown, prefer = 'return=representation'): Promise<T> {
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

export async function restPatch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(restUrl(path), {
    method: 'PATCH',
    headers: serviceHeaders({ Prefer: 'return=representation' }),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Supabase REST ${res.status}: ${await res.text()}`);
  return await res.json() as T;
}
