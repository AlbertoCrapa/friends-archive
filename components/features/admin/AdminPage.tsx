// /admin, one tab at a time: each tab reads only what it draws.

import Link from 'next/link';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { getAdminOverview, getAllowedEmails, getMigrationStatus, type AdminOverview } from '@/lib/adminOverview';
import { getUsageReport } from '@/lib/usage/query';
import { formatRelativeDate } from '@/lib/utils';
import { getTypePluralLabel } from '@/types';
import type { MediaType } from '@/types';
import { ActivityCharts } from './ActivityCharts';
import { AllowEmailForm, AnnounceForm, RemoveEmail, ServiceChecks } from './AdminForms';
import { ApiUsageDashboard } from './ApiUsageDashboard';
import { SupabaseMeters } from './SupabaseMeters';

export const ADMIN_TABS = { overview: 'Overview', people: 'People and groups', access: 'Access', health: 'Health', usage: 'API usage' } as const;
export type AdminTab = keyof typeof ADMIN_TABS;

const SQL = 'docs/migrations/2026-12-25_admin_overview.sql';
const n = (v: number) => v.toLocaleString('en-GB');
const when = (iso: string | null) => (iso ? formatRelativeDate(iso) : 'Never');

function Panel({ title, caption, children }: { title: string; caption?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4 sm:p-5">
      <h2 className="text-[15px] font-semibold text-stone-50">{title}</h2>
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

async function Overview() {
  const [{ data: o, error }, { data: migrations }, report] = await Promise.all([getAdminOverview(), getMigrationStatus(), getUsageReport()]);
  if (!o) return <NeedsSql error={error} />;
  const missing = (migrations ?? []).filter((m) => !m.done).length;
  // Only what somebody has to do something about.
  const todo: { text: string; tab: AdminTab }[] = [
    ...(missing ? [{ text: `${missing} SQL ${missing === 1 ? 'file has' : 'files have'} not been run`, tab: 'health' as const }] : []),
    ...report.providers.filter((p) => !p.configured).map((p) => ({ text: `${p.label} has no key (${p.keyEnv})`, tab: 'health' as const })),
    ...report.providers.filter((p) => (p.percent ?? 0) >= 70).map((p) => ({ text: `${p.label} has used ${Math.round(p.percent!)}% of its quota`, tab: 'usage' as const })),
    // A few timeouts are weather; a third of all calls failing is a broken key.
    ...report.providers.filter((p) => p.errors30d >= 5 && p.errors30d * 3 > p.upstream30d).map((p) => ({ text: `${p.label} fails often: ${n(p.errors30d)} of ${n(p.upstream30d)} calls`, tab: 'health' as const })),
  ];
  return (
    <div className="space-y-8">
      <Panel title="Needs attention">
        {todo.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-stone-300"><CircleCheck aria-hidden className="h-4 w-4 text-emerald-400" /> Nothing right now.</p>
        ) : (
          <ul className="space-y-1">
            {todo.map((t) => (
              <li key={t.text}>
                <Link href={`/admin?tab=${t.tab}`} className="flex min-h-11 items-center gap-2 text-sm text-stone-100 hover:text-white sm:min-h-9">
                  <TriangleAlert aria-hidden className="h-4 w-4 shrink-0 text-warn-300" /> {t.text}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Totals o={o} />
      <div className="space-y-3">
        <h2 className="text-[15px] font-semibold text-stone-50">Last 30 days</h2>
        <ActivityCharts days={o.days} />
      </div>
      <Panel title="Catalogue quality" caption="Titles a member could still improve from the edit dialog.">
        <p className="text-sm text-stone-300">
          {n(o.totals.not_linked)} of {n(o.totals.titles)} titles are not linked to a provider, {n(o.totals.no_artwork)} have no artwork.
        </p>
      </Panel>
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
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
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
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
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

export async function AdminPage({ tab }: { tab: AdminTab }) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-50">Admin</h1>
      <nav aria-label="Admin sections" className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(Object.keys(ADMIN_TABS) as AdminTab[]).map((t) => (
          <Link
            key={t}
            href={t === 'overview' ? '/admin' : `/admin?tab=${t}`}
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
      {tab === 'usage' && <ApiUsageDashboard report={await getUsageReport()} />}
    </div>
  );
}
