'use client';

// The filtered half of API usage. The filters live in the URL, so the server
// does the reading and a reload or a shared link shows the same thing.

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { GlideSelect } from '@/components/micro/GlideSelect';
import { RubberSegment } from '@/components/micro/RubberSegment';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Input } from '@/components/ui/input';
import { PROVIDER_METERS } from '@/lib/usage/providers';
import type { UsageDetail } from '@/lib/usage/query';
import { change, filterSearch, NO_FILTERS, OUTCOMES, PERIODS, type CallGroup, type UsageFilters } from '@/lib/usage/stats';
import { cn } from '@/lib/utils';
import { Panel, PROVIDER_CONFIG } from './ApiUsageDashboard';

const n = (v: number) => v.toLocaleString('en-GB');
const percent = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
/** One decimal while it matters: 0.4% failing is not 0%. */
const pc = (v: number) => `${v > 0 && v < 10 ? v.toFixed(1) : Math.round(v)}%`;
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);
const stamp = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const options = (from: Record<string, { label: string }>) => Object.entries(from).map(([value, { label }]) => ({ value, label }));

const Dot = ({ provider }: { provider: string }) => (
  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: PROVIDER_CONFIG[provider]?.color ?? 'transparent' }} />
);

export function UsageExplorer({ filters, detail }: { filters: UsageFilters; detail: UsageDetail | null }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [q, setQ] = useState(filters.q);
  useEffect(() => setQ(filters.q), [filters.q]);

  const set = (patch: Partial<UsageFilters>) => start(() => router.replace(`/admin${filterSearch({ ...filters, ...patch })}`, { scroll: false }));
  const search = filterSearch(filters);

  return (
    <section id="calls" aria-label="Calls" className="scroll-mt-24 space-y-4">
      <div className="archive-bar flex flex-wrap items-center gap-2">
        <RubberSegment ariaLabel="Period" options={options(PERIODS)} value={filters.period} onChange={(period) => set({ period: period as UsageFilters['period'] })} />
        <GlideSelect
          ariaLabel="Provider"
          options={[{ value: '', label: 'Every provider' }, ...PROVIDER_METERS.map((p) => ({ value: p.id, label: p.label, icon: <Dot provider={p.id} /> }))]}
          value={filters.provider}
          onChange={(provider) => set({ provider: provider as UsageFilters['provider'], endpoint: '' })}
        />
        <GlideSelect ariaLabel="Outcome" options={options(OUTCOMES)} value={filters.outcome} onChange={(outcome) => set({ outcome: outcome as UsageFilters['outcome'] })} />
        <form
          role="search"
          className="w-full sm:w-52"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q });
          }}
        >
          <Input type="search" enterKeyHint="search" aria-label="Search by endpoint or status, then press Enter" placeholder="Endpoint or status, Enter" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => q !== filters.q && set({ q })} className="h-9" />
        </form>
        {filters.endpoint && (
          <Button variant="secondary" onClick={() => set({ endpoint: '' })} aria-label={`Stop filtering by ${filters.endpoint}`} className="max-w-full">
            <span className="truncate font-mono text-[12px]">{filters.endpoint}</span> <X aria-hidden />
          </Button>
        )}
        {search && <Button variant="ghost" onClick={() => { setQ(''); set(NO_FILTERS); }}>Reset</Button>}
        {detail && detail.read > 0 && (
          <Button asChild variant="outline" className="sm:ml-auto">
            <a href={`/admin/export${search}`} download><Download aria-hidden /> CSV, {n(detail.read)} {detail.read === 1 ? 'call' : 'calls'}</a>
          </Button>
        )}
      </div>

      <div aria-busy={busy} className={cn('space-y-4 transition-opacity', busy && 'opacity-50')}>
        {!detail ? (
          <p role="alert" className="py-10 text-center text-sm text-stone-300">The calls could not be read. Reload to try again.</p>
        ) : detail.read === 0 ? (
          <p className="py-10 text-center text-sm text-stone-300">{search ? 'No call matches these filters.' : 'No provider call has been recorded yet. Search for a film or a game and this fills in.'}</p>
        ) : (
          <Results filters={filters} detail={detail} onEndpoint={(g) => set({ endpoint: g.name, provider: g.provider as UsageFilters['provider'] })} />
        )}
      </div>
    </section>
  );
}

function Results({ filters, detail, onEndpoint }: { filters: UsageFilters; detail: UsageDetail; onEndpoint: (g: CallGroup) => void }) {
  const { totals, previous } = detail;
  const total = totals.upstream + totals.cached;
  const everything = filters.outcome === 'all';
  const period = PERIODS[filters.period];
  const before = previous && previous.upstream + previous.cached;
  const moved = previous && change(everything ? totals.upstream : total, everything ? previous.upstream : before!);
  const compared = !previous ? 'Nothing earlier to compare with' : moved === null ? `None in the ${period.label} before` : moved === 0 ? `Same as the ${period.label} before` : `${Math.abs(moved)}% ${moved > 0 ? 'more' : 'fewer'} than the ${period.label} before`;

  const drawn = PROVIDER_METERS.map((p) => p.id).filter((id) => detail.buckets.some((b) => b[id] > 0));
  const busiest = detail.buckets.reduce((top, b) => (sumOf(b) > sumOf(top) ? b : top));
  function sumOf(b: UsageDetail['buckets'][number]) {
    return PROVIDER_METERS.reduce((sum, p) => sum + b[p.id], 0);
  }
  const hourly = filters.period === '24h';

  return (
    <>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 py-2 lg:grid-cols-4">
        <Figure label={everything ? 'Reached a provider' : 'Matching calls'} value={n(everything ? totals.upstream : total)} note={compared} />
        {everything && (
          <>
            <Figure label="Failed" value={pc(percent(totals.failed, totals.upstream))} note={`${n(totals.failed)} ${totals.failed === 1 ? 'call' : 'calls'}${previous && previous.upstream > 0 ? `, was ${pc(percent(previous.failed, previous.upstream))}` : ''}`} />
            <Figure label="From the cache" value={pc(percent(totals.cached, total))} note={`${n(totals.cached)} calls, judged by their speed${previous && before ? `, was ${pc(percent(previous.cached, before))}` : ''}`} />
          </>
        )}
        {detail.p95Ms > 0 && <Figure label="Average wait" value={ms(detail.avgMs)} note={`95 in 100 took ${ms(detail.p95Ms)} or less`} />}
      </dl>

      {detail.readFrom && (
        <p className="text-[13px] text-stone-300">
          The totals count all {n(total)} calls. The charts, waits and tables below, and the CSV, use the newest {n(detail.read)}, back to {stamp(detail.readFrom)} UTC.
        </p>
      )}

      <div className={cn('grid grid-cols-1 gap-4', !hourly && 'lg:grid-cols-[2fr_1fr]')}>
        <Panel
          title={everything ? 'Calls that reached a provider' : OUTCOMES[filters.outcome].label}
          caption={`Per ${hourly ? 'hour' : 'day'}, UTC. Busiest: ${busiest.label}, ${n(sumOf(busiest))} ${sumOf(busiest) === 1 ? 'call' : 'calls'}.${everything ? ' Cache hits are left out: they spend no quota.' : ''}`}
        >
          <ChartContainer config={PROVIDER_CONFIG} style={{ height: 260 }}>
            <AreaChart data={detail.buckets} margin={{ left: -18, right: 6, top: 6 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={28} tickMargin={8} />
              <YAxis tickLine={false} axisLine={false} width={46} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              {drawn.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
              {drawn.map((id) => (
                <Area key={id} type="monotone" dataKey={id} stackId="calls" stroke={`var(--color-${id})`} fill={`var(--color-${id})`} fillOpacity={0.25} strokeWidth={1.5} isAnimationActive={false} />
              ))}
            </AreaChart>
          </ChartContainer>
        </Panel>
        {!hourly && (
          <Panel title="Hours of the day" caption="The same calls added up by hour, UTC.">
            <ChartContainer config={{ calls: { label: 'Calls', color: 'var(--chart-volume)' } }} style={{ height: 260 }}>
              <BarChart data={detail.hours} margin={{ left: -18, right: 6, top: 6 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} interval={5} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} width={46} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="calls" fill="var(--color-calls)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
          </Panel>
        )}
      </div>

      <Breakdown groups={detail.groups} onEndpoint={onEndpoint} />

      <Panel title={everything ? 'What came back wrong' : 'Latest matching calls'} caption="The newest 50 at most, times in UTC. “No answer” is a timeout or a dead host.">
        {detail.latest.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-stone-300">Nothing failed.</p>
        ) : (
          <ul tabIndex={0} aria-label="Calls" className="max-h-96 divide-y divide-white/[0.05] overflow-y-auto">
            {detail.latest.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2 text-[12.5px]">
                <span className="flex min-w-0 items-center gap-2">
                  <Dot provider={c.provider} />
                  <span className="truncate font-mono text-[12px] text-stone-200" title={c.endpoint}>{c.endpoint}</span>
                </span>
                <span className="ml-auto flex shrink-0 gap-3 tabular-nums text-stone-400">
                  <span className={c.ok ? undefined : 'text-red-300'}>{c.status ?? 'No answer'}</span>
                  <span>{c.cached ? 'cache' : ms(c.duration_ms)}</span>
                  <span>{stamp(c.created_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="border-l border-stone-700 pl-4">
      <dt className="text-sm text-stone-300">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums tracking-tight text-stone-50">{value}</dd>
      <dd className="text-[13px] leading-snug text-stone-400">{note}</dd>
    </div>
  );
}

const COLUMNS = [
  { key: 'upstream', label: 'Reached', value: (g: CallGroup) => g.upstream, show: n },
  { key: 'cached', label: 'Cached', value: (g: CallGroup) => g.cached, show: n },
  { key: 'failed', label: 'Failed', value: (g: CallGroup) => g.failed, show: n },
  { key: 'rate', label: 'Fail rate', value: (g: CallGroup) => percent(g.failed, g.upstream), show: pc },
  { key: 'avgMs', label: 'Average', value: (g: CallGroup) => g.avgMs, show: ms },
  { key: 'p95Ms', label: '95th', value: (g: CallGroup) => g.p95Ms, show: ms },
] as const;
const SHORT = 12;

function Breakdown({ groups, onEndpoint }: { groups: UsageDetail['groups']; onEndpoint: (g: CallGroup) => void }) {
  const [by, setBy] = useState<keyof UsageDetail['groups']>('endpoint');
  const [sort, setSort] = useState({ key: 'upstream' as string, down: true });
  const [all, setAll] = useState(false);
  const { value } = COLUMNS.find((c) => c.key === sort.key)!;
  const rows = [...groups[by]].sort((a, b) => (value(b) - value(a)) * (sort.down ? 1 : -1) || a.name.localeCompare(b.name));

  return (
    <Panel title="What spends it" caption={by === 'endpoint' ? 'Press an endpoint to look at it alone, a column to sort by it.' : 'Press a column to sort by it.'}>
      <RubberSegment ariaLabel="Group by" options={[{ value: 'endpoint', label: 'Endpoint' }, { value: 'provider', label: 'Provider' }, { value: 'status', label: 'Status' }]} value={by} onChange={(v) => setBy(v as typeof by)} />
      <div className="-mx-4 mt-3 overflow-x-auto px-4">
        <table className="w-full whitespace-nowrap text-[13px]">
          <thead>
            <tr className="text-stone-400">
              <th scope="col" className="py-1 pr-3 text-left font-medium capitalize">{by}</th>
              {COLUMNS.map((c) => {
                const on = c.key === sort.key;
                const Arrow = sort.down ? ArrowDown : ArrowUp;
                return (
                  <th key={c.key} scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined} className="py-1 pl-3 text-right font-medium">
                    <button type="button" onClick={() => setSort({ key: c.key, down: on ? !sort.down : true })} className={cn('inline-flex min-h-11 items-center gap-1 whitespace-nowrap hover:text-stone-50 sm:min-h-8', on && 'text-stone-50')}>
                      {on && <Arrow aria-hidden className="size-3" />} {c.label}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, all ? undefined : SHORT).map((g) => (
              <tr key={g.key} className="border-t border-white/[0.05]">
                <td className="max-w-[10.5rem] py-1 pr-3 sm:max-w-[18rem]">
                  <span className="flex items-center gap-2 text-stone-200">
                    {g.provider && <Dot provider={g.provider} />}
                    {by === 'endpoint' ? (
                      <button type="button" title={g.name} onClick={() => onEndpoint(g)} className="min-h-11 min-w-0 truncate text-left font-mono text-[12px] hover:text-white hover:underline sm:min-h-7">{g.name}</button>
                    ) : (
                      <span className="flex min-h-9 items-center">{g.name}</span>
                    )}
                  </span>
                </td>
                {COLUMNS.map((c) => (
                  <td key={c.key} className={cn('py-1 pl-3 text-right tabular-nums', (c.key === 'failed' || c.key === 'rate') && g.failed > 0 ? 'text-red-300' : c.key === sort.key ? 'text-stone-100' : 'text-stone-400')}>{c.show(c.value(g))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > SHORT && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Button>}
    </Panel>
  );
}
