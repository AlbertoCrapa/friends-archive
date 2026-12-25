// The service role, for operator-only code. Never import from a client
// component, and never call without requireAdmin() first: it bypasses RLS.
import 'server-only';

/** One PostgREST call as the service role. `data` is null on any failure. */
export async function serviceFetch<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<{ data: T | null; error: string | null }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { data: null, error: 'SUPABASE_SERVICE_ROLE_KEY is not set.' };
  try {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      method: init.method ?? 'GET',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.prefer ? { Prefer: init.prefer } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    return res.ok ? { data: json as T, error: null } : { data: null, error: json?.message ?? `HTTP ${res.status}` };
  } catch {
    return { data: null, error: 'Supabase did not answer.' };
  }
}
