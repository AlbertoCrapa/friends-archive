// ============================================
// Shared fetch helper for external provider adapters.
// Enforces a short timeout and NEVER throws — a failed external call must
// degrade to an empty result set, not break the request.
//
// It is also the app's ONLY door out to a metered provider, which is why the
// usage meter is wired in here and nowhere else: every adapter that gets
// written from now on is counted without its author having to remember.
// ============================================

import { providerForUrl, endpointLabel } from '@/lib/usage/providers';
import { quotaUsed, recordApiCall } from '@/lib/usage/record';

const DEFAULT_TIMEOUT_MS = 3000;
/** Past this much of a quota nobody calls that provider any more, whatever the feature. */
const QUOTA_STOP = 0.95;

/**
 * Fetch JSON with a hard timeout. Returns null on any failure (timeout, non-2xx,
 * network error, bad JSON) so callers can fall back to manual entry silently.
 *
 * `timeoutMs` is per-call: fast providers (TMDB, RAWG) keep the short default,
 * while Open Library — whose search endpoint routinely takes 4–5s — needs more.
 *
 * `revalidateSeconds` is how long Next may serve the same URL from its own
 * server-side cache. See the note on the fetch call: for reference data this is
 * the cheapest layer we have, because it is shared across every user.
 *
 * `body` turns it into an uncached JSON POST (Gemini) — same timeout, same
 * meter, same never-throws.
 */
export async function fetchJson<T>(
  url: string,
  headers?: Record<string, string>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  revalidateSeconds: number = 3600,
  body?: unknown
): Promise<T | null> {
  // Metered providers only: image CDNs and anything unrecognised are null.
  // ponytail: this also hides answers Next has cached, which fetch cannot tell us beforehand.
  const provider = providerForUrl(url);
  if (provider && ((await quotaUsed(provider)) ?? 0) >= QUOTA_STOP) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  let status: number | null = null;
  let ok = false;
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined
        ? { method: 'POST', body: JSON.stringify(body), cache: 'no-store' as const }
        : { next: { revalidate: revalidateSeconds } }),
      // External reference data is stable; let Next cache identical queries.
      //
      // This cache is SHARED BETWEEN USERS — it lives on the server, keyed by
      // the request — which is what makes the item sheet cheap: the first
      // friend to open a title pays the provider call, everyone else that day
      // is served from here without a single upstream request. Callers that
      // read reference data nobody edits (a synopsis, a runtime) pass a longer
      // window; search keeps the short default because a typed query is
      // different every time anyway.
    });
    status = res.status;
    if (!res.ok) return null;
    const json = (await res.json()) as T;
    ok = true;
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (provider) {
      // recordApiCall is synchronous and returns immediately: it hands the
      // insert to Next's after() and nothing here is awaited. So this adds a
      // few microseconds to the provider call, not a database round trip —
      // and it swallows every error by design, so a broken meter can never
      // turn a working search into a failed one.
      recordApiCall({
        provider,
        endpoint: endpointLabel(url),
        ok,
        status,
        durationMs: Date.now() - startedAt,
      });
    }
  }
}
