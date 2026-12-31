// /admin, one tab at a time: each tab reads only what it draws.

import Link from 'next/link';
import { ChevronRight, CircleCheck, TriangleAlert } from 'lucide-react';
import { getAdminOverview, getAllowedEmails, getMigrationStatus, type AdminOverview } from '@/lib/adminOverview';
import { getUsageDetail, getUsageReport, type ProviderUsage, type UsageReport } from '@/lib/usage/query';
import type { UsageFilters } from '@/lib/usage/stats';
import { formatRelativeDate } from '@/lib/utils';
import { getTypePluralLabel } from '@/types';
import type { MediaType } from '@/types';
import { ActivityCharts } from './ActivityCharts';
import { AllowEmailForm, AnnounceForm, RemoveEmail, ServiceChecks } from './AdminForms';
import { ApiUsageDashboard } from './ApiUsageDashboard';
import { SupabaseMeters } from './SupabaseMeters';
import { UsageExplorer } from './UsageExplorer';

export const ADMIN_TABS = { usage: 'API usage', overview: 'Overview', people: 'People and groups', access: 'Access', health: 'Health' } as const;
export type AdminTab = keyof typeof ADMIN_TABS;

const tabHref = (tab: AdminTab) => (tab === 'usage' ? '/admin' : `/admin?tab=${tab}`);

const SQL = 'docs/migrations/2026-12-25_admin_overview.sql';
const n = (v: number) => v.toLocaleString('en-GB');
const when = (iso: string | null) => (iso ? formatRelativeDate(iso) : 'Never');

/** With `tab`, the heading leads to the tab the panel sums up. */
function Panel({ title, caption, tab, children }: { title: string; caption?: string; tab?: AdminTab; children: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4 sm:p-5">
      <h2 className="text-[15px] font-semibold text-stone-50">
        {tab ? (
          <Link href={tabHref(tab)} className="-my-3 flex min-h-11 items-center justify-between hover:underline">
            {title} <ChevronRight aria-hidden className="h-4 w-4 text-stone-400" />
          </Link>
        ) : (
          title
        )}
      </h2>
      {caption && <p className="mt-0.5 text-[13px] text-stone-400">{caption}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function NeedsSql({ error }: { error: string | null }) {
  return (
    <Panel title="This part needs one SQL file" caption={`Run ${SQL} in the Supabase SQL editor, then reload.`}>
      <p className="text-[13px] text-stone-400">Supabase said: {error}</p>
    </Panel>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr className="border-b border-stone-700 text-[13px] text-stone-400">
            {head.map((h, i) => <th key={h} className={`py-2 pr-4 font-medium ${i > 1 ? 'text-right' : ''}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-800">
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} className={`py-2.5 pr-4 ${j === 0 ? 'text-stone-100' : 'text-stone-300'} ${j > 1 ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Totals({ o }: { o: AdminOverview }) {
  const t = o.totals;
  const facts: [string, number, string][] = [
    ['Members', t.members, `${n(t.members_new_30d)} joined in 30 days`],
    ['Active this week', t.active_7d, `${n(t.active_30d)} signed in within 30 days`],
    ['Groups', t.groups_public + t.groups_private, `${n(t.groups_public)} public, ${n(t.groups_private)} private`],
    ['Titles', t.titles, (Object.entries(o.types) as [MediaType, number][]).map(([k, v]) => `${n(v)} ${getTypePluralLabel(k).toLowerCase().replace(/^tv/, 'TV')}`).join(', ')],
    ['Finished', t.finished, 'Times a member completed a title'],
    ['Comments', t.comments, `${n(t.requests_waiting)} join ${t.requests_waiting === 1 ? 'request' : 'requests'} waiting`],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-3">
      {facts.map(([label, value, note]) => (
        <div key={label} className="border-l border-stone-700 pl-4">
          <dt className="text-sm text-stone-300">{label}</dt>
          <dd className="text-3xl font-semibold tabular-nums tracking-tight text-stone-50">{n(value)}</dd>
          <dd className="text-[13px] text-stone-400">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Facts({ rows }: { rows: [string, string, string?][] }) {
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(([label, value, href]) => (
        <div key={label} className="flex items-baseline justify-between gap-3">
          <dt className="text-stone-400">{label}</dt>
          <dd className="text-right tabular-nums text-stone-100">{href ? <Link href={href} className="underline decoration-stone-600 underline-offset-4 hover:decoration-stone-100">{value}</Link> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Recent({ rows }: { rows: { name: string; href: string | null; note: string }[] }) {
  if (rows.length === 0) return <p className="text-sm text-stone-300">None yet.</p>;
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r, i) => (
        <li key={i} className="flex items-baseline justify-between gap-3">
          {r.href ? <Link href={r.href} className="min-w-0 truncate text-stone-100 hover:underline">{r.name}</Link> : <span className="text-stone-400">{r.name}</span>}
          <span className="shrink-0 text-[13px] text-stone-400">{r.note}</span>
        </li>
      ))}
    </ul>
  );
}

interface Todo {
  text: string;
  href: string;
}

/** Only what somebody has to do something about, the most pressing first. */
function whatNeedsDoing({ providers, ready, footprint }: UsageReport, missing: number): Todo[] {
  const calls = (id: string, more = '') => `/admin?period=7d&provider=${id}${more}#calls`;
  return [
    ...providers.filter((p) => (p.percent ?? 0) >= 70).map((p) => ({ text: `${p.label} has used ${Math.round(p.percent!)}% of its quota for this ${p.quota!.per}`, href: calls(p.id) })),
    // A few timeouts are weather; a third of all calls failing is a broken key.
    ...providers.filter((p) => p.week.errors >= 5 && p.week.errors * 3 > p.week.calls).map((p) => ({ text: `${p.label} fails often: ${n(p.week.errors)} of ${n(p.week.calls)} calls in 7 days`, href: calls(p.id, '&outcome=failed') })),
    ...providers.filter((p) => !p.configured).map((p) => ({ text: `${p.label} has no key (${p.keyEnv})`, href: tabHref('health') })),
    ...(missing ? [{ text: `${missing} SQL ${missing === 1 ? 'file has' : 'files have'} not been run`, href: tabHref('health') }] : []),
    ...(ready ? [] : [{ text: 'Calls to outside providers are not being counted', href: tabHref('usage') }]),
    ...footprint.meters.filter((m) => (m.percent ?? 0) >= 70).map((m) => ({ text: `Supabase ${m.label.toLowerCase()} is at ${Math.round(m.percent!)}% of the free plan`, href: tabHref('health') })),
    ...providers
      .filter((p) => p.quota?.per === 'month' && (p.percent ?? 0) < 70 && (p.projected ?? 0) > p.quota.calls)
      .map((p) => ({ text: `${p.label} is heading for about ${n(p.projected!)} calls this month, over its ${n(p.quota!.calls)} (an estimate)`, href: calls(p.id) })),
    // Against its own past, not one limit for all: Gemini takes seconds on a good day.
    ...providers
      .filter((p) => p.week.calls >= 20 && p.week.usualMs > 0 && p.week.avgMs >= 500 && p.week.avgMs >= p.week.usualMs * 1.5)
      .map((p) => ({ text: `${p.label} is slower than usual: ${n(p.week.avgMs)} ms on average in 7 days, ${n(p.week.usualMs)} ms before`, href: calls(p.id, '&outcome=slow') })),
  ];
}

async function Overview() {
  const [{ data: o, error }, { data: migrations }, { data: emails }, report] = await Promise.all([getAdminOverview(), getMigrationStatus(), getAllowedEmails(), getUsageReport()]);
  const missing = (migrations ?? []).filter((m) => !m.done).length;
  const todo = whatNeedsDoing(report, missing);
  const { providers, footprint } = report;
  const add = (pick: (p: ProviderUsage) => number) => providers.reduce((sum, p) => sum + pick(p), 0);
  const fullest = providers.filter((p) => p.percent !== null).sort((a, b) => b.percent! - a.percent!)[0];
  const top = [...providers].sort((a, b) => b.week.calls - a.week.calls)[0];
  const unknown = 'Unknown';
  return (
    <div className="space-y-6">
      <Panel title="Needs attention">
        {todo.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-stone-300"><CircleCheck aria-hidden className="h-4 w-4 text-emerald-400" /> All fine. Nothing needs you right now.</p>
        ) : (
          <ul className="space-y-1">
            {todo.map((t) => (
              <li key={t.text}>
                <Link href={t.href} className="flex min-h-11 items-center gap-2 text-sm text-stone-100 hover:text-white hover:underline sm:min-h-9">
                  <TriangleAlert aria-hidden className="h-4 w-4 shrink-0 text-warn-300" /> <span className="min-w-0 flex-1">{t.text}</span>
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-stone-400" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="API usage" tab="usage">
          {report.ready ? (
            <Facts
              rows={[
                ['Calls today', n(add((p) => p.upstreamToday)), '/admin?period=24h#calls'],
                ['Calls in 7 days', n(add((p) => p.week.calls)), '/admin?period=7d#calls'],
                ['Failed in 7 days', n(add((p) => p.week.errors)), '/admin?period=7d&outcome=failed#calls'],
                ['Most called', top.week.calls ? top.label : 'None', `/admin?period=7d&provider=${top.id}#calls`],
                ['Closest to its quota', `${fullest.label}, ${Math.round(fullest.percent!)}%`],
              ]}
            />
          ) : (
            <p className="text-sm text-stone-300">Not counting yet.</p>
          )}
        </Panel>
        <Panel title="Access" tab="access">
          <Facts
            rows={[
              ['Emails that can register', emails ? n(emails.length) : unknown],
              ['Last one allowed', emails ? when(emails[0]?.created_at ?? null) : unknown],
              ['Members', o ? n(o.totals.members) : unknown],
              ['Joined in 30 days', o ? n(o.totals.members_new_30d) : unknown],
            ]}
          />
        </Panel>
        <Panel title="Health" tab="health">
          <Facts
            rows={[
              ['SQL files run', migrations ? `${migrations.length - missing} of ${migrations.length}` : unknown],
              ['Provider keys set', `${providers.filter((p) => p.keyEnv && p.configured).length} of ${providers.filter((p) => p.keyEnv).length}`],
              ...(footprint.ready ? footprint.meters.map((m): [string, string] => [m.label, `${m.usedLabel} of ${m.limitLabel}`]) : [['Supabase space', unknown] as [string, string]]),
            ]}
          />
        </Panel>
      </div>
      {!o ? (
        <NeedsSql error={error} />
      ) : (
        <>
          <Panel title="People and groups" tab="people">
            <Totals o={o} />
          </Panel>
          <div className="space-y-3">
            <h2 className="text-[15px] font-semibold text-stone-50">Last 30 days</h2>
            <ActivityCharts days={o.days} />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Panel title="Seen last" tab="people">
              <Recent rows={o.members.slice(0, 5).map((m) => ({ name: m.nickname, href: `/profile/${m.nickname}`, note: when(m.last_seen) }))} />
            </Panel>
            <Panel title="Groups adding titles" tab="people">
              <Recent rows={o.groups.slice(0, 5).map((g) => ({ name: g.name ?? 'Private group', href: g.id && `/groups/${g.id}`, note: `${n(g.titles)} titles, ${g.last_added ? when(g.last_added).toLowerCase() : 'none yet'}` }))} />
            </Panel>
            <Panel title="Catalogue quality" caption="Titles a member could still improve from the edit dialog.">
              <Facts rows={[['Not linked to a provider', `${n(o.totals.not_linked)} of ${n(o.totals.titles)}`], ['Without artwork', `${n(o.totals.no_artwork)} of ${n(o.totals.titles)}`]]} />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

async function People() {
  const { data: o, error } = await getAdminOverview();
  if (!o) return <NeedsSql error={error} />;
  return (
    <div className="space-y-6">
      <Panel title="Members" caption="Last 100 seen. Nicknames only.">
        <Table
          head={['Member', 'Last sign-in', 'Joined', 'Groups', 'Added', 'Finished']}
          rows={o.members.map((m) => [<Link key="n" href={`/profile/${m.nickname}`} className="hover:underline">{m.nickname}</Link>, when(m.last_seen), when(m.joined), n(m.groups), n(m.added), n(m.finished)])}
        />
      </Panel>
      <Panel title="Groups" caption="The 50 with the newest titles. A private group is counted, not named.">
        <Table
          head={['Group', 'Owner', 'Members', 'Titles', 'Last title', 'Created']}
          rows={o.groups.map((g) => [g.id ? <Link key="n" href={`/groups/${g.id}`} className="hover:underline">{g.name}</Link> : <span key="n" className="text-stone-400">Private group</span>, g.owner, n(g.members), n(g.titles), when(g.last_added), when(g.created_at)])}
        />
      </Panel>
    </div>
  );
}

async function Access() {
  const [{ data: emails, error }, { data: o }] = await Promise.all([getAllowedEmails(), getAdminOverview()]);
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
      <Panel title="Who can register" caption="Only these emails can create an account. Removing one does not touch an account that already exists.">
        <AllowEmailForm />
        {error && <p className="mt-4 text-sm text-red-200">{error}</p>}
        <ul className="mt-4 max-h-[28rem] divide-y divide-stone-800 overflow-y-auto">
          {(emails ?? []).map((e) => (
            <li key={e.email} className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate text-stone-100">{e.email}</span>
                {e.note && <span className="block truncate text-[13px] text-stone-400">{e.note}</span>}
              </span>
              <RemoveEmail email={e.email} />
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Announcement" caption="Appears in every member's bell.">
        <AnnounceForm members={o?.totals.members ?? null} />
      </Panel>
    </div>
  );
}

async function Health() {
  const [{ data: migrations, error }, report] = await Promise.all([getMigrationStatus(), getUsageReport()]);
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
      <div className="space-y-6">
        <Panel title="Outside services" caption="One real call to each. A wrong key shows up here, not in front of a member.">
          <ServiceChecks />
        </Panel>
        <SupabaseMeters footprint={report.footprint} />
      </div>
      {migrations ? (
        <Panel title="Database updates" caption="Files in docs/migrations. A missing one goes in the Supabase SQL editor.">
          <ul className="divide-y divide-stone-800">
            {[...migrations].sort((a, b) => Number(a.done) - Number(b.done) || b.migration.localeCompare(a.migration)).map((m) => (
              <li key={m.migration} className="flex items-center gap-3 py-2 text-sm">
                {m.done ? <CircleCheck aria-hidden className="h-4 w-4 shrink-0 text-emerald-400" /> : <TriangleAlert aria-hidden className="h-4 w-4 shrink-0 text-warn-300" />}
                <span className="min-w-0 flex-1 truncate text-stone-200">{m.migration}.sql</span>
                <span className={m.done ? 'text-stone-400' : 'text-warn-200'}>{m.done ? 'Done' : 'Not run'}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : (
        <NeedsSql error={error} />
      )}
    </div>
  );
}

async function Usage({ filters }: { filters: UsageFilters }) {
  const [report, detail] = await Promise.all([getUsageReport(), getUsageDetail(filters)]);
  return (
    <div className="space-y-6">
      <ApiUsageDashboard report={report} />
      {report.ready && <UsageExplorer filters={filters} detail={detail} />}
    </div>
  );
}

export async function AdminPage({ tab, filters }: { tab: AdminTab; filters: UsageFilters }) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-50">Admin</h1>
      <nav aria-label="Admin sections" className="swipe-row -mx-6 flex scroll-px-6 gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(Object.keys(ADMIN_TABS) as AdminTab[]).map((t) => (
          <Link
            key={t}
            href={tabHref(t)}
            aria-current={t === tab ? 'page' : undefined}
            className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-stone-700 px-4 text-sm text-stone-300 hover:border-stone-500 hover:text-stone-50 aria-[current=page]:border-transparent aria-[current=page]:bg-stone-50 aria-[current=page]:font-medium aria-[current=page]:text-stone-900 sm:min-h-9"
          >
            {ADMIN_TABS[t]}
          </Link>
        ))}
      </nav>
      {tab === 'overview' && <Overview />}
      {tab === 'people' && <People />}
      {tab === 'access' && <Access />}
      {tab === 'health' && <Health />}
      {tab === 'usage' && <Usage filters={filters} />}
    </div>
  );
}
