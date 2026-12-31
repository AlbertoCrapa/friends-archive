// The meter's arithmetic and its filters: no reads, no React, so the page, the
// export and the test all use the same ones. Days and hours are UTC, like the
// views in the database.
import { METER_BY_ID, type ApiProvider } from './providers';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const SLOW_MS = 1000;

export const PERIODS = {
  '24h': { label: '24 hours', step: HOUR, steps: 24 },
  '7d': { label: '7 days', step: DAY, steps: 7 },
  '30d': { label: '30 days', step: DAY, steps: 30 },
  '90d': { label: '90 days', step: DAY, steps: 90 },
} as const;
export type Period = keyof typeof PERIODS;

/** What each outcome means to PostgREST. */
export const OUTCOMES = {
  all: { label: 'All calls', query: '' },
  failed: { label: 'Failed', query: '&ok=is.false' },
  silent: { label: 'No answer', query: '&ok=is.false&status=is.null' },
  slow: { label: 'Slow, over 1 s', query: `&duration_ms=gte.${SLOW_MS}` },
  cached: { label: 'From the cache', query: '&cached=is.true' },
} as const;
export type Outcome = keyof typeof OUTCOMES;

export interface UsageFilters {
  period: Period;
  provider: ApiProvider | '';
  outcome: Outcome;
  /** One exact call shape, chosen from the table. */
  endpoint: string;
  /** Part of a call shape, or a three-digit status. */
  q: string;
}
export const NO_FILTERS: UsageFilters = { period: '30d', provider: '', outcome: 'all', endpoint: '', q: '' };

/** Filters out of a URL. Anything unknown falls back to its default. */
export function parseFilters(params: Record<string, string | string[] | undefined>): UsageFilters {
  const get = (key: string) => (typeof params[key] === 'string' ? (params[key] as string).trim().slice(0, 200) : '');
  const pick = <T extends object, D>(from: T, key: string, fallback: D) => (Object.hasOwn(from, get(key)) ? (get(key) as keyof T) : fallback);
  return {
    period: pick(PERIODS, 'period', NO_FILTERS.period),
    provider: pick(METER_BY_ID, 'provider', NO_FILTERS.provider),
    outcome: pick(OUTCOMES, 'outcome', NO_FILTERS.outcome),
    endpoint: get('endpoint'),
    // `*` and `%` are wildcards to PostgREST's ilike; none of these is in a call shape.
    q: get('q').replace(/[^\w/:.#-]/g, ''),
  };
}

/** Back into a query string, without the defaults: '' when nothing is set. */
export function filterSearch(filters: Partial<UsageFilters>): string {
  const set = Object.entries(filters).filter(([key, value]) => value && value !== NO_FILTERS[key as keyof UsageFilters]);
  return set.length ? `?${new URLSearchParams(set)}` : '';
}

/** Whole days (or hours) up to now, and the same stretch just before it, cut at the same time of day. */
export function windowOf(period: Period, now: number) {
  const { step, steps } = PERIODS[period];
  const from = Math.floor(now / step) * step - (steps - 1) * step;
  return { from, to: now, previousFrom: from - steps * step, previousTo: now - steps * step };
}

export function callsQuery(filters: UsageFilters, from: number, to: number): string {
  const { provider, outcome, endpoint, q } = filters;
  return (
    `created_at=gte.${new Date(from).toISOString()}&created_at=lt.${new Date(to).toISOString()}${OUTCOMES[outcome].query}` +
    (provider ? `&provider=eq.${provider}` : '') +
    (endpoint ? `&endpoint=eq.${encodeURIComponent(endpoint)}` : '') +
    (q ? (/^\d{3}$/.test(q) ? `&status=eq.${q}` : `&endpoint=ilike.${encodeURIComponent(`*${q}*`)}`) : '')
  );
}

/** Whole-number percentage change, or null when there was nothing to compare with. */
export const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

/**
 * Calls by the end of the month, if the days left look like the last seven
 * full ones. `days` ends today, one entry per day, starting no earlier than the
 * first call on record. null before there is one full day to go by.
 */
export function projectMonth(days: { day: string; calls: number }[]): number | null {
  const today = days.at(-1);
  const recent = days.slice(-8, -1);
  if (!today || recent.length === 0) return null;
  const usual = recent.reduce((n, d) => n + d.calls, 0) / recent.length;
  const [year, month, date] = today.day.split('-').map(Number);
  const daysLeft = new Date(Date.UTC(year, month, 0)).getUTCDate() - date;
  const before = days.slice(0, -1).filter((d) => d.day.startsWith(today.day.slice(0, 7))).reduce((n, d) => n + d.calls, 0);
  return Math.round(before + Math.max(today.calls, usual) + usual * daysLeft);
}

export interface Call {
  provider: string;
  endpoint: string;
  ok: boolean;
  /** null when nothing ever came back. */
  status: number | null;
  cached: boolean;
  duration_ms: number;
  created_at: string;
}

export interface CallGroup {
  key: string;
  name: string;
  /** Empty when the group spans providers. */
  provider: string;
  upstream: number;
  cached: number;
  failed: number;
  avgMs: number;
  p95Ms: number;
}

/** Mean and 95th percentile of the wait, over calls that left for a provider. */
export function waits(calls: Call[]): { avgMs: number; p95Ms: number } {
  const ms = calls.filter((c) => !c.cached).map((c) => c.duration_ms).sort((a, b) => a - b);
  if (ms.length === 0) return { avgMs: 0, p95Ms: 0 };
  return { avgMs: Math.round(ms.reduce((n, v) => n + v, 0) / ms.length), p95Ms: ms[Math.ceil(ms.length * 0.95) - 1] };
}

function groupBy(calls: Call[], nameOf: (c: Call) => string, perProvider: boolean): CallGroup[] {
  const groups = new Map<string, Call[]>();
  for (const call of calls) {
    const key = perProvider ? `${call.provider} ${nameOf(call)}` : nameOf(call);
    const group = groups.get(key);
    if (group) group.push(call);
    else groups.set(key, [call]);
  }
  return [...groups].map(([key, mine]) => {
    const cached = mine.filter((c) => c.cached).length;
    return { key, name: nameOf(mine[0]), provider: perProvider ? mine[0].provider : '', upstream: mine.length - cached, cached, failed: mine.filter((c) => !c.ok).length, ...waits(mine) };
  });
}

export const groupings = (calls: Call[]) => ({
  endpoint: groupBy(calls, (c) => c.endpoint, true),
  provider: groupBy(calls, (c) => METER_BY_ID[c.provider as ApiProvider]?.label ?? c.provider, true),
  status: groupBy(calls, (c) => (c.status === null ? 'No answer' : String(c.status)), false),
});

export type Bucket = { at: number; label: string } & Record<ApiProvider, number>;

/** One entry per day (or hour) of the window, empty ones included. */
export function bucketCalls(calls: Call[], period: Period, from: number, to: number): Bucket[] {
  const { step } = PERIODS[period];
  const start = Math.floor(from / step) * step;
  const buckets: Bucket[] = [];
  for (let at = start; at <= to; at += step) {
    // Pinned locale and zone: the server and the browser must write the same label.
    const label = new Date(at).toLocaleString('en-GB', step === HOUR ? { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
    buckets.push({ at, label, tmdb: 0, rawg: 0, openlibrary: 0, gemini: 0, omdb: 0 });
  }
  for (const call of calls) {
    const bucket = buckets[Math.floor((Date.parse(call.created_at) - start) / step)];
    if (bucket && Object.hasOwn(METER_BY_ID, call.provider)) bucket[call.provider as ApiProvider] += 1;
  }
  return buckets;
}

export function hoursOfDay(calls: Call[]): { label: string; calls: number }[] {
  const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, calls: 0 }));
  for (const call of calls) hours[new Date(call.created_at).getUTCHours()].calls += 1;
  return hours;
}
