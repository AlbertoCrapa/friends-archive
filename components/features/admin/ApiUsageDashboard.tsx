'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ExternalLink, KeyRound, TriangleAlert } from 'lucide-react';
import type { ChartConfig } from '@/components/ui/chart';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { ProviderUsage, UsageReport } from '@/lib/usage/query';

/**
 * Colour means the same thing here as everywhere else in the app: the kind of
 * thing being counted. TMDB is what fills the movie shelf, RAWG the games,
 * Open Library the books — so each provider wears the hue its own media type
 * already wears on the archive charts.
 */
export const PROVIDER_CONFIG: ChartConfig = {
  tmdb: { label: 'TMDB', color: 'var(--chart-movie)' },
  rawg: { label: 'RAWG', color: 'var(--chart-video_game)' },
  openlibrary: { label: 'Open Library', color: 'var(--chart-book)' },
  // Not a shelf of its own — it reads links for all of them. The one hue left.
  gemini: { label: 'Gemini', color: 'var(--chart-tv_series)' },
  omdb: { label: 'OMDb', color: 'var(--color-stone-400)' },
};

/** Where a gauge stops being informative and starts being a warning. */
const WARN_AT = 70;
const DANGER_AT = 90;

function toneFor(percent: number | null): 'calm' | 'warn' | 'danger' {
  if (percent === null) return 'calm';
  if (percent >= DANGER_AT) return 'danger';
  if (percent >= WARN_AT) return 'warn';
  return 'calm';
}

export function ApiUsageDashboard({ report }: { report: UsageReport }) {
  // Something worth putting at the top of the page: the single provider
  // closest to its own ceiling. That is the only number that ever needs
  // acting on, and it should not have to be found by reading three cards.
  const tightest = useMemo(() => {
    const gauged = report.providers.filter((p) => p.percent !== null);
    if (gauged.length === 0) return null;
    return gauged.reduce((worst, p) => (p.percent! > worst.percent! ? p : worst));
  }, [report.providers]);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-stone-50">
            API usage
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-snug text-stone-400">
            Every call this app makes to an outside provider, counted where it
            leaves us. The provider&apos;s own dashboard is still the billing
            truth. This is the part they can&apos;t tell you: which of our
            calls, on which day, and what the cache saved.
          </p>
        </div>
        <p className="text-[12px] text-stone-400">
          Read at {report.generatedAt.slice(11, 16)} UTC
        </p>
      </header>

      {!report.ready && (
        <Notice tone="warn">
          The meter isn&apos;t recording yet. Run{' '}
          <code className="rounded bg-stone-800 px-1 py-0.5 text-[12px] text-stone-300">
            docs/migrations/2026-09-22_api_usage.sql
          </code>{' '}
          in the Supabase SQL editor — until that table exists every number
          below is a zero, and no provider call is being counted.
        </Notice>
      )}

      {report.ready && tightest && tightest.percent !== null && tightest.percent >= WARN_AT && (
        <Notice tone={tightest.percent >= DANGER_AT ? 'danger' : 'warn'}>
          <strong className="font-semibold text-stone-100">{tightest.label}</strong> is at{' '}
          {Math.round(tightest.percent)}% of {tightest.quota?.label}. At the
          ceiling it stops answering and the app falls back to manual entry
          without telling anyone.
        </Notice>
      )}

      {/* One row on a phone: five cards on top of each other hid everything below. */}
      <div className="swipe-row -mx-6 flex scroll-px-6 gap-3 overflow-x-auto px-6 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 xl:grid-cols-3">
        {report.providers.map((provider) => (
          <ProviderCard key={provider.id} provider={provider} />
        ))}
      </div>

    </div>
  );
}

function ProviderCard({ provider }: { provider: ProviderUsage }) {
  const tone = toneFor(provider.percent);
  const colour = PROVIDER_CONFIG[provider.id]?.color ?? 'var(--color-accent)';
  // A cache hit is a call we didn't have to buy. Stating it as a share of the
  // total is the honest way to show it: it is the reason the spend is low.
  const total = provider.upstream30d + provider.cached30d;
  const savedShare = total > 0 ? Math.round((provider.cached30d / total) * 100) : 0;

  return (
    <section className="flex w-[17.5rem] shrink-0 flex-col rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4 md:w-auto">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-stone-100">
            {provider.label}
          </h3>
          <p className="mt-0.5 text-[12px] text-stone-400">
            {provider.quota ? provider.quota.label : 'No published cap'}
          </p>
        </div>
        {provider.keyEnv === null ? (
          <Badge variant="secondary">keyless</Badge>
        ) : provider.configured ? (
          <Badge variant="public">
            <KeyRound aria-hidden /> key set
          </Badge>
        ) : (
          <Badge variant="destructive">
            <TriangleAlert aria-hidden /> no key
          </Badge>
        )}
      </div>

      <p className="mt-3 flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn(
            'text-[30px] font-semibold leading-none tracking-[-0.03em]',
            tone === 'danger' ? 'text-red-300' : tone === 'warn' ? 'text-warn-300' : 'text-stone-50',
          )}
          style={{ fontVariationSettings: '"opsz" 64' }}
        >
          {provider.spent.toLocaleString('en-GB')}
        </span>
        <span className="text-[13px] text-stone-400">
          {provider.quota
            ? `of ${provider.quota.calls.toLocaleString('en-GB')} ${provider.quota.per === 'day' ? 'today' : 'this month'}`
            : `calls this month`}
        </span>
      </p>

      {provider.percent !== null ? (
        <div
          className="mt-3 h-[6px] overflow-hidden rounded-full bg-[var(--chart-grid)]"
          role="img"
          aria-label={`${Math.round(provider.percent)}% of ${provider.label} quota used`}
        >
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{
              width: `${Math.max(provider.percent, provider.spent > 0 ? 1.5 : 0)}%`,
              background:
                tone === 'danger'
                  ? 'var(--color-destructive)'
                  : tone === 'warn'
                    ? 'var(--color-warning)'
                    : colour,
            }}
          />
        </div>
      ) : (
        // No cap to be a fraction of, so the 30-day shape does the work
        // instead — a flat line is fine, a cliff is the thing to notice.
        <Sparkline values={provider.trend} colour={colour} />
      )}

      <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.05] pt-3">
        <Stat label="Today" value={provider.upstreamToday.toLocaleString('en-GB')} />
        <Stat
          label="Cache saved"
          value={`${savedShare}%`}
          hint={`${provider.cached30d.toLocaleString('en-GB')} calls`}
        />
        <Stat
          label="Failed"
          value={String(provider.errors30d)}
          tone={provider.errors30d > 0 ? 'bad' : undefined}
        />
      </dl>

      {provider.projected !== null && provider.quota?.per !== 'day' && (
        <p className="mt-3 text-[13px] leading-snug text-stone-300">
          About{' '}
          <span className={cn('font-semibold tabular-nums', provider.quota?.per === 'month' && provider.projected > provider.quota.calls && 'text-warn-300')}>
            {provider.projected.toLocaleString('en-GB')}
          </span>{' '}
          calls by the end of the month. An estimate from the last 7 days.
        </p>
      )}
      {provider.quota?.per === 'day' && provider.peak && (
        <p className="mt-3 text-[13px] leading-snug text-stone-300">
          Busiest day: {provider.peak.calls.toLocaleString('en-GB')} on {shortDay(provider.peak.day)},{' '}
          {provider.peak.calls * 100 < provider.quota.calls ? 'under 1' : Math.round((provider.peak.calls / provider.quota.calls) * 100)}% of a day&apos;s quota.
        </p>
      )}

      <p className="mt-3 text-[12px] leading-snug text-stone-400">{provider.note}</p>

      <p className="mt-auto flex flex-wrap gap-x-4 pt-3 text-[13px] text-stone-300">
        <Link href={`/admin?provider=${provider.id}#calls`} className="inline-flex min-h-11 items-center hover:text-stone-50 hover:underline sm:min-h-6">
          See its calls
        </Link>
        <a href={provider.dashboardUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 hover:text-stone-50 hover:underline sm:min-h-6">
          Their dashboard <ExternalLink className="size-3" aria-hidden />
        </a>
      </p>
    </section>
  );
}

const shortDay = (day: string) => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'bad';
}) {
  return (
    <div>
      <dt className="text-[12px] text-stone-400">{label}</dt>
      <dd
        className={cn(
          'mt-0.5 text-[15px] font-medium tabular-nums',
          tone === 'bad' ? 'text-red-300' : 'text-stone-200',
        )}
      >
        {value}
        {hint && <span className="ml-1 text-[11.5px] text-stone-400">{hint}</span>}
      </dd>
    </div>
  );
}

/**
 * Thirty days in 40 pixels. Hand-drawn rather than a chart component: at this
 * size there are no axes, no tooltip and no legend to earn the weight.
 */
function Sparkline({ values, colour }: { values: number[]; colour: string }) {
  const peak = Math.max(1, ...values);
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * 100;
      const y = 100 - (value / peak) * 100;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="mt-3 h-[34px] w-full"
      aria-hidden
    >
      <polyline
        points={points}
        fill="none"
        stroke={colour}
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Notice({
  tone,
  children,
}: {
  tone: 'warn' | 'danger';
  children: React.ReactNode;
}) {
  return (
    <p
      className={cn(
        'flex items-start gap-2 rounded-[var(--radius-lg)] border px-4 py-3 text-[13px] leading-snug',
        tone === 'danger'
          ? 'border-red-500/25 bg-red-500/10 text-red-200'
          : 'border-warn-500/25 bg-warn-500/10 text-warn-200',
      )}
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function Panel({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4">
      <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-stone-100">{title}</h3>
      <p className="mb-3 mt-0.5 text-[12.5px] leading-snug text-stone-400">{caption}</p>
      {children}
    </section>
  );
}
