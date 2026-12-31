'use client';

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { TitleSheet, useAddWork, type SheetGroup } from '@/components/features/home/TitleSheet';
import type { Credit } from '@/lib/people';

const EASE = [0.22, 1, 0.36, 1] as const;
const FIRST_PAGE = 18;

/** Crew jobs folded into the few tabs people actually look for. */
function bucket(job: string | null): string {
  if (!job) return 'Crew';
  if (/director/i.test(job) && !/(photography|art|casting|assistant|second unit)/i.test(job)) return 'Directing';
  if (/(writer|screenplay|story|novel|teleplay|characters|author)/i.test(job)) return 'Writing';
  if (/producer/i.test(job)) return 'Producing';
  return 'Crew';
}
const ORDER = ['Acting', 'Directing', 'Writing', 'Producing', 'Crew'];

type Sort = 'popular' | 'newest';
type Kind = 'all' | 'movie' | 'tv_series';

/** A row of pill buttons with a sliding highlight. */
function Pills<T extends string>({ id, value, options, onChange }: { id: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex shrink-0 gap-1 rounded-full bg-stone-900 p-1 ring-1 ring-white/[0.06]">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className="relative min-h-9 rounded-full px-3.5 text-[13px] font-medium text-stone-400 aria-selected:text-stone-900"
        >
          {o.value === value && <motion.span layoutId={id} transition={{ duration: 0.3, ease: EASE }} className="absolute inset-0 rounded-full bg-stone-50" />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * A filmography as a wall of posters, not a list: a long career fills the
 * screen instead of a thin column of text. Popular first, because "what is
 * this person in that I'd know?" is the usual question; Newest is one tap away.
 */
export function PersonWorks({ acting, crew, groups, userId }: { acting: Credit[]; crew: Credit[]; groups: SheetGroup[]; userId: string }) {
  const tabs = useMemo(() => {
    const map = new Map<string, Credit[]>();
    if (acting.length) map.set('Acting', acting);
    for (const c of crew) {
      const b = bucket(c.job);
      const list = map.get(b) ?? [];
      if (!list.some((x) => x.external_id === c.external_id)) list.push(c);
      map.set(b, list);
    }
    return ORDER.filter((t) => map.has(t)).map((t) => ({ name: t, credits: map.get(t)! }));
  }, [acting, crew]);

  // A director's page opens on Directing.
  const [tab, setTab] = useState(() => (tabs.find((t) => t.name === 'Directing' && t.credits.length > acting.length) ?? tabs[0])?.name ?? '');
  const [sort, setSort] = useState<Sort>('popular');
  const [kind, setKind] = useState<Kind>('all');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Credit | null>(null);
  const addWork = useAddWork(userId);

  const current = tabs.find((t) => t.name === tab) ?? tabs[0];
  const list = useMemo(() => {
    if (!current) return [];
    const filtered = current.credits.filter((c) => kind === 'all' || c.type === kind);
    return [...filtered].sort((a, b) => (sort === 'popular' ? b.votes - a.votes : (b.year ?? 9999) - (a.year ?? 9999)));
  }, [current, sort, kind]);
  if (!current) return null;

  const hasSeries = current.credits.some((c) => c.type === 'tv_series');
  const hasFilms = current.credits.some((c) => c.type === 'movie');
  const shown = all ? list : list.slice(0, FIRST_PAGE);

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight text-stone-50">Filmography</h2>

      <div className="swipe-row -mx-6 flex scroll-px-6 gap-2 overflow-x-auto overflow-y-hidden px-6 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Pills
          id="pw-tab"
          value={current.name}
          options={tabs.map((t) => ({ value: t.name, label: `${t.name} ${t.credits.length}` }))}
          onChange={(v) => {
            setTab(v);
            setAll(false);
            setKind('all');
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Pills id="pw-sort" value={sort} options={[{ value: 'popular', label: 'Popular' }, { value: 'newest', label: 'Newest' }]} onChange={setSort} />
        {hasSeries && hasFilms && (
          <Pills
            id="pw-kind"
            value={kind}
            options={[{ value: 'all', label: 'All' }, { value: 'movie', label: 'Films' }, { value: 'tv_series', label: 'Series' }]}
            onChange={setKind}
          />
        )}
      </div>

      <motion.ul
        key={`${current.name}${sort}${kind}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6"
      >
        {shown.map((c) => (
          <li key={`${c.external_id}${c.role}`}>
            <button onClick={() => setOpen(c)} className="group block w-full text-left">
              <span className="block aspect-[2/3] overflow-hidden rounded-[var(--radius-md)] border border-white/[0.06] bg-stone-900">
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
                ) : (
                  <span className="grid h-full place-items-center p-2 text-center text-xs text-stone-500">{c.title}</span>
                )}
              </span>
              <span className="mt-1.5 block truncate text-[13px] font-medium text-stone-100">{c.title}</span>
              <span className="block truncate text-[11.5px] text-stone-500">
                {[c.year ?? 'Upcoming', c.role].filter(Boolean).join(' · ')}
              </span>
            </button>
          </li>
        ))}
      </motion.ul>

      {list.length > FIRST_PAGE && (
        <button
          onClick={() => setAll((v) => !v)}
          className="mx-auto block min-h-11 rounded-full border border-stone-700 px-5 text-sm text-stone-200 transition-colors hover:border-stone-500"
        >
          {all ? 'Show less' : `Show all ${list.length}`}
        </button>
      )}

      <TitleSheet work={open} onClose={() => setOpen(null)} groups={groups} onAdd={addWork} />
    </section>
  );
}
