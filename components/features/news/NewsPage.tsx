'use client';

// The whole wire. Filters are local: every story is already on the page, so
// changing section costs no request.

import { useEffect, useState } from 'react';
import type { NewsSection, Story, Topic } from '@/lib/news';
import { dayLabel, LeadStory, WireRow } from './Story';

const SEEN_KEY = 'fa:news-seen';
const STEP = 30;
// Not imported from lib/news: that would ship the feed reader to the phone.
const SECTIONS: NewsSection[] = ['Film', 'TV', 'Games', 'Books'];

type Filter = 'All' | 'Yours' | NewsSection;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className="min-h-11 shrink-0 rounded-full border border-stone-700 px-4 text-sm text-stone-300 transition-colors hover:border-stone-500 hover:text-stone-50 aria-pressed:border-transparent aria-pressed:bg-stone-50 aria-pressed:font-medium aria-pressed:text-stone-900 sm:min-h-9"
    >
      {children}
    </button>
  );
}

const SCROLLER = 'swipe-row -mx-6 flex scroll-px-6 gap-2 overflow-x-auto overflow-y-hidden px-6 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export function NewsPage({ stories, hot, lead, now }: { stories: Story[]; hot: Topic[]; lead: Story | null; now: number }) {
  const [filter, setFilter] = useState<Filter>('All');
  const [topic, setTopic] = useState<string | null>(null);
  const [shown, setShown] = useState(STEP);
  // When this device last opened the page. Read once, then moved to now.
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    try {
      setSeen(localStorage.getItem(SEEN_KEY));
      localStorage.setItem(SEEN_KEY, new Date(now).toISOString());
    } catch {}
  }, [now]);

  const about = hot.find((t) => t.label === topic);
  const front = filter === 'All' && !about;
  const matching = stories.filter((s) =>
    about ? about.urls.includes(s.url) : filter === 'All' || (filter === 'Yours' ? s.related : s.section === filter)
  );
  // The front page keeps the wire to news and puts opinion beside it. A filtered
  // view is a search: everything, in one line.
  const wire = front ? matching.filter((s) => s.url !== lead?.url && (s.kind === 'news' || s.kind === 'trailer')) : matching;
  const aside = front
    ? ([['Reviews', 'review'], ['Longer reads', 'feature']] as const).map(([title, kind]) => ({ title, items: matching.filter((s) => s.kind === kind).slice(0, 6) }))
    : [];
  const yours = stories.filter((s) => s.related);
  const fresh = seen ? stories.filter((s) => s.date > seen).length : 0;
  const visible = wire.slice(0, shown);

  const pick = (f: Filter, t: string | null = null) => {
    setFilter(f);
    setTopic(t);
    setShown(STEP);
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight text-stone-50">News</h1>
        <p className="text-sm text-stone-400">
          {new Date(now).toLocaleDateString('en-GB', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' })}
          {`. ${stories.length} stories from ${new Set(stories.map((s) => s.source)).size} newsrooms`}
          {fresh > 0 && `, ${fresh} new since your last visit`}
        </p>
      </header>

      <div className="space-y-2">
        <div role="group" aria-label="Sections" className={SCROLLER}>
          {(['All', ...(yours.length ? ['Yours' as const] : []), ...SECTIONS] as Filter[]).map((f) => (
            <Chip key={f} on={!about && filter === f} onClick={() => pick(f)}>
              {f === 'Yours' ? `In your groups (${yours.length})` : f}
            </Chip>
          ))}
        </div>
        {hot.length > 0 && (
          <div role="group" aria-label="Most covered" className={`${SCROLLER} items-center`}>
            <span className="shrink-0 text-sm text-stone-400">Most covered</span>
            {hot.map((t) => (
              <Chip key={t.label} on={topic === t.label} onClick={() => (topic === t.label ? pick('All') : pick('All', t.label))}>
                {t.label} <span className="tabular-nums opacity-70">{t.urls.length}</span>
              </Chip>
            ))}
          </div>
        )}
      </div>

      <div className={front ? 'grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]' : 'max-w-3xl'}>
        <div className="min-w-0 space-y-6">
          {front && lead && <LeadStory story={lead} now={now} />}
          {visible.length === 0 && <p className="py-10 text-stone-300">Nothing here in the last ten days.</p>}
          <div>
            {visible.map((s, i) => {
              const label = dayLabel(s.date, now);
              const opens = i === 0 || dayLabel(visible[i - 1].date, now) !== label;
              return (
                <div key={s.url} className={opens ? '' : 'border-t border-stone-800/80'}>
                  {opens && <h2 className="border-b border-stone-700 pb-2 pt-6 text-sm font-semibold text-stone-100 first:pt-0">{label}</h2>}
                  <WireRow story={s} now={now} fresh={!!seen && s.date > seen} />
                </div>
              );
            })}
          </div>
          {wire.length > shown && (
            <button onClick={() => setShown((n) => n + STEP)} className="min-h-11 w-full rounded-[var(--radius-md)] border border-stone-700 text-sm text-stone-200 hover:border-stone-500">
              Show older
            </button>
          )}
        </div>

        {front && (
          <aside className="space-y-10">
            {aside.filter((a) => a.items.length > 0).map(({ title, items }) => (
              <section key={title}>
                <h2 className="border-b border-stone-700 pb-2 text-sm font-semibold text-stone-100">{title}</h2>
                <div className="divide-y divide-stone-800/80">
                  {items.map((s) => <WireRow key={s.url} story={s} now={now} photo={false} dated />)}
                </div>
              </section>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}
