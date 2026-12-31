// ============================================
// The write half of the API meter.
// Server-only. One row per outbound provider call, posted with the service
// role key AFTER the response has been handed back to the caller.
// ============================================

import { after } from 'next/server';
import { METER_BY_ID, type ApiProvider } from './providers';

/**
 * Below this, the response did not cross the network — it came out of Next's
 * shared fetch cache and cost the provider nothing. A real round trip to
 * TMDB, RAWG or Open Library is tens to hundreds of milliseconds; a cache
 * read is a file read. See the note on `cached` in the migration: this is an
 * inference, and deliberately generous, because over-counting an upstream
 * call is the safe direction to be wrong in.
 */
const CACHE_HIT_MS = 15;

/**
 * Calls whose endpoint ends in `#tag` over the last 24 hours, across every
 * server. null when the meter cannot say: a caller with a budget must stop then.
 */
export async function callsToday(tag: string): Promise<number | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  try {
    const res = await fetch(`${url}/rest/v1/api_usage?select=id&created_at=gte.${since}&endpoint=like.*${encodeURIComponent(`#${tag}`)}`, {
      method: 'HEAD',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'count=exact' },
      signal: AbortSignal.timeout(3000),
      cache: 'no-store',
    });
    const total = Number(res.headers.get('content-range')?.split('/')[1] ?? NaN);
    return res.ok && Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

/** The count is read again this often; in between, this server adds its own calls to it. */
const RECOUNT_MS = 300_000;
const counted = new Map<ApiProvider, { at: number; calls: Promise<number | null>; since: number }>();

/**
 * How much of a provider's quota is gone, 0 to 1, across every server. null when
 * it has no quota or the meter cannot say. This is what makes a runaway loop, or
 * one member with a script, stop at our limit instead of the provider's.
 */
export async function quotaUsed(provider: ApiProvider): Promise<number | null> {
  const quota = METER_BY_ID[provider].quota;
  if (!quota) return null;
  let entry = counted.get(provider);
  if (!entry || Date.now() - entry.at > RECOUNT_MS) {
    entry = { at: Date.now(), calls: countCalls(provider, quota.per), since: 0 };
    counted.set(provider, entry);
  }
  const calls = await entry.calls;
  return calls === null ? null : (calls + entry.since) / quota.calls;
}

async function countCalls(provider: ApiProvider, per: 'day' | 'month'): Promise<number | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const today = new Date().toISOString().slice(0, 10);
  const since = `${per === 'month' ? `${today.slice(0, 7)}-01` : today}T00:00:00Z`;
  try {
    const res = await fetch(`${url}/rest/v1/api_usage?select=id&provider=eq.${provider}&cached=is.false&created_at=gte.${since}`, {
      method: 'HEAD',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'count=exact' },
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    });
    const total = Number(res.headers.get('content-range')?.split('/')[1] ?? NaN);
    return res.ok && Number.isFinite(total) ? total : null;
  } catch {
    return null; // The meter is down: the app goes on.
  }
}

export interface ApiCallRecord {
  provider: ApiProvider;
  endpoint: string;
  ok: boolean;
  /** null when nothing ever came back (timeout, abort, DNS). */
  status: number | null;
  durationMs: number;
}

/**
 * Write one call to the meter.
 *
 * Deliberately fire-and-forget, and deliberately silent. The meter is
 * bookkeeping: a member searching for a film must never wait on it, and must
 * never see it fail. Every failure path here — no service key configured,
 * table not migrated yet, Supabase down — ends in the same place, which is
 * nothing happening.
 *
 * `after()` hands the work to Next to run once the response is flushed, which
 * is what keeps it off the user's clock on a serverless host (a bare promise
 * can be killed when the function returns). Outside a request context —
 * a script, a test — it falls back to just letting the promise run.
 */
export function recordApiCall(call: ApiCallRecord): void {
  const cached = call.ok && call.durationMs < CACHE_HIT_MS;
  const entry = counted.get(call.provider);
  if (entry && !cached) entry.since += 1;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return;

  const row = {
    provider: call.provider,
    endpoint: call.endpoint,
    ok: call.ok,
    status: call.status,
    cached,
    duration_ms: Math.round(call.durationMs),
  };

  const write = () =>
    fetch(`${url}/rest/v1/api_usage`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
      // Never cached, never metered — this is our own database, not a provider.
      cache: 'no-store',
    }).catch(() => {});

  try {
    after(write);
  } catch {
    // No request context to attach to; run it loose rather than lose it.
    void write();
  }
}
