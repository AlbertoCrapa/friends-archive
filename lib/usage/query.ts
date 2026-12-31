// ============================================
// The read half of the API meter.
// Server-only. Reads the rolled-up views with the service role and shapes
// them into exactly what the admin page draws.
// ============================================

// Server-only: this file reads with the SERVICE ROLE key. It must never be
// imported from a 'use client' module — the key would be bundled to the browser.
import { PROVIDER_METERS, type ApiProvider } from './providers';
import { bucketCalls, callsQuery, DAY, groupings, hoursOfDay, projectMonth, waits, windowOf, type Bucket, type Call, type UsageFilters } from './stats';
import { getSupabaseFootprint, type SupabaseFootprint } from './supabase';

const DAYS = 30;

interface DailyRow {
  provider: string;
  day: string; // 'YYYY-MM-DD'
  calls: number;
  upstream_calls: number;
  errors: number;
  avg_ms: number;
}

export interface ProviderUsage {
  id: ApiProvider;
  label: string;
  configured: boolean;
  keyEnv: string | null;
  dashboardUrl: string;
  note: string;
  quota: { calls: number; per: 'day' | 'month'; label: string } | null;
  /** Calls that actually reached the provider inside the quota window. */
  spent: number;
  /** spent / quota as a percentage, or null when the provider publishes no cap. */
  percent: number | null;
  upstreamToday: number;
  upstream30d: number;
  cached30d: number;
  errors30d: number;
  avgMs: number;
  /** Upstream calls per day over the whole window, for the sparkline. */
  trend: number[];
  /** An estimate: calls by the end of this month at the pace of the last 7 full days. */
  projected: number | null;
  /** The busiest of the last 30 days. */
  peak: { day: string; calls: number } | null;
  /** The last 7 days, beside the average wait of the 23 before them. */
  week: { calls: number; errors: number; avgMs: number; usualMs: number };
}

export interface UsageReport {
  /** False when the table hasn't been migrated yet — the page says so plainly. */
  ready: boolean;
  providers: ProviderUsage[];
  /** Supabase isn't metered by counting calls - see lib/usage/supabase.ts. */
  footprint: SupabaseFootprint;
  generatedAt: string;
}

/**
 * Read one of the meter's views over PostgREST with the service role.
 *
 * Raw fetch rather than a Supabase client on purpose: the client in
 * lib/supabase/server.ts is built around the *user's* cookie session, and
 * this data is explicitly not the user's. Returns null — not an empty array —
 * when the read fails, so the caller can tell "no traffic yet" apart from
 * "the migration hasn't been run".
 */
async function readView<T>(path: string): Promise<T[] | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  try {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as T[];
  } catch {
    return null;
  }
}

/** UTC 'YYYY-MM-DD' — the same key the view groups on. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Everything the admin page needs, in one pass.
 *
 * The window is 30 days of daily rows; quota spend is counted over each
 * provider's own window (RAWG bills by calendar month, our Open Library
 * budget resets daily), which is why the two numbers on a card can disagree
 * and both be right.
 */
export async function getUsageReport(): Promise<UsageReport> {
  const now = Date.now();
  const today = dayKey(new Date(now));
  const since = dayKey(new Date(now - (DAYS - 1) * DAY));
  const monthStart = `${today.slice(0, 7)}-01`;

  const [daily, footprint] = await Promise.all([
    // On the 31st the month is older than the 30 days.
    readView<DailyRow>(`api_usage_daily?day=gte.${since < monthStart ? since : monthStart}&order=day.asc`),
    getSupabaseFootprint(),
  ]);
  const rows = daily ?? [];

  // Every day from the first one on record: a day with no traffic is a zero,
  // a day before the meter existed is not.
  const days: string[] = [];
  for (let at = Date.parse(rows[0]?.day ?? today); at <= now; at += DAY) days.push(dayKey(new Date(at)));

  const providers: ProviderUsage[] = PROVIDER_METERS.map((meter) => {
    const mine = rows.filter((row) => row.provider === meter.id);
    const sum = (list: DailyRow[], pick: (row: DailyRow) => number) => list.reduce((total, row) => total + pick(row), 0);
    // Weight the average by the calls behind it: a quiet day with one slow
    // response must not drag the mean as hard as a busy one.
    const avgMs = (list: DailyRow[]) => Math.round(sum(list, (r) => r.avg_ms * r.upstream_calls) / Math.max(1, sum(list, (r) => r.upstream_calls)));

    const month = mine.filter((r) => r.day >= monthStart);
    const last30 = mine.filter((r) => r.day >= since);
    const weekStart = dayKey(new Date(now - 6 * DAY));
    const week = last30.filter((r) => r.day >= weekStart);
    const perDay = days.map((day) => ({ day, calls: mine.find((r) => r.day === day)?.upstream_calls ?? 0 }));

    const upstream30d = sum(last30, (r) => r.upstream_calls);
    const upstreamToday = perDay.at(-1)?.calls ?? 0;
    // Each provider's cap is counted over ITS window, not ours.
    const spent = meter.quota?.per === 'day' ? upstreamToday : sum(month, (r) => r.upstream_calls);
    const peak = last30.reduce<DailyRow | null>((top, r) => (r.upstream_calls > (top?.upstream_calls ?? 0) ? r : top), null);

    return {
      id: meter.id,
      label: meter.label,
      configured: meter.keyEnv === null || Boolean(process.env[meter.keyEnv]),
      keyEnv: meter.keyEnv,
      dashboardUrl: meter.dashboardUrl,
      note: meter.note,
      quota: meter.quota,
      spent,
      percent: meter.quota ? Math.min(100, (spent / meter.quota.calls) * 100) : null,
      upstreamToday,
      upstream30d,
      cached30d: sum(last30, (r) => r.calls - r.upstream_calls),
      errors30d: sum(last30, (r) => r.errors),
      avgMs: avgMs(last30),
      trend: perDay.slice(-DAYS).map((d) => d.calls),
      projected: mine.length ? projectMonth(perDay) : null,
      peak: peak && { day: peak.day, calls: peak.upstream_calls },
      week: { calls: sum(week, (r) => r.upstream_calls), errors: sum(week, (r) => r.errors), avgMs: avgMs(week), usualMs: avgMs(last30.filter((r) => r.day < weekStart)) },
    };
  });

  return { ready: daily !== null, providers, footprint, generatedAt: new Date(now).toISOString() };
}

const PAGE = 1000;
/** ponytail: the breakdowns are added up here from at most this many calls (the totals are counted by the database); a grouping SQL function if a period outgrows it. */
const MAX_CALLS = 10_000;

/** How many calls match, counted by the database: no rows travel. */
async function countCalls(query: string): Promise<number | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  try {
    const res = await fetch(`${url}/rest/v1/api_usage?select=id&${query}`, {
      method: 'HEAD',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'count=exact' },
      cache: 'no-store',
    });
    const total = Number(res.headers.get('content-range')?.split('/')[1] ?? NaN);
    return res.ok && Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

/** The newest matching calls, up to MAX_CALLS. null when any page fails: part of a list must not pass for all of it. */
async function readCalls(query: string, total: number): Promise<Call[] | null> {
  const pages = Math.ceil(Math.min(total, MAX_CALLS) / PAGE);
  const read = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      readView<Call>(`api_usage?select=provider,endpoint,ok,status,cached,duration_ms,created_at&${query}&order=created_at.desc,id.desc&limit=${PAGE}&offset=${i * PAGE}`),
    ),
  );
  return read.some((page) => page === null) ? null : (read.flat() as Call[]);
}

/** Every matching call for the CSV, capped like the page. */
export async function exportCalls(filters: UsageFilters): Promise<Call[] | null> {
  const { from, to } = windowOf(filters.period, Date.now());
  const query = callsQuery(filters, from, to);
  const total = await countCalls(query);
  return total === null ? null : readCalls(query, total);
}

interface Totals {
  upstream: number;
  cached: number;
  failed: number;
}

export interface UsageDetail {
  totals: Totals;
  /** null when the record does not reach back over the whole period before. */
  previous: Totals | null;
  /** How many calls the breakdowns below were added up from. */
  read: number;
  /** When there were more than that: the oldest call read. */
  readFrom: string | null;
  avgMs: number;
  p95Ms: number;
  buckets: Bucket[];
  hours: { label: string; calls: number }[];
  groups: ReturnType<typeof groupings>;
  /** The newest failures, or the newest matches once an outcome is chosen. */
  latest: Call[];
}

/** The part of the page the filters act on. null when the meter cannot be read. */
export async function getUsageDetail(filters: UsageFilters): Promise<UsageDetail | null> {
  const { from, to, previousFrom, previousTo } = windowOf(filters.period, Date.now());
  const query = callsQuery(filters, from, to);
  const count = async (q: string): Promise<Totals | null> => {
    const [upstream, cached, failed] = await Promise.all([countCalls(`${q}&cached=is.false`), countCalls(`${q}&cached=is.true`), countCalls(`${q}&ok=is.false`)]);
    return upstream === null || cached === null || failed === null ? null : { upstream, cached, failed };
  };
  const [totals, before, oldest] = await Promise.all([
    count(query),
    count(callsQuery(filters, previousFrom, previousTo)),
    readView<{ created_at: string }>('api_usage?select=created_at&order=created_at.asc&limit=1'),
  ]);
  if (!totals) return null;
  const total = totals.upstream + totals.cached;
  const calls = await readCalls(query, total);
  if (!calls) return null;

  const cut = total > calls.length ? (calls.at(-1)?.created_at ?? null) : null;
  // Cache hits cost nothing, so they are charted only when asked for.
  const charted = filters.outcome === 'all' ? calls.filter((c) => !c.cached) : calls;
  return {
    totals,
    previous: oldest?.[0] && Date.parse(oldest[0].created_at) <= previousFrom ? before : null,
    read: calls.length,
    readFrom: cut,
    ...waits(calls),
    buckets: bucketCalls(charted, filters.period, cut ? Date.parse(cut) : from, to),
    hours: hoursOfDay(charted),
    groups: groupings(calls),
    latest: (filters.outcome === 'all' ? calls.filter((c) => !c.ok) : calls).slice(0, 50),
  };
}
