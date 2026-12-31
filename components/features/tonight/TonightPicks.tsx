'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Check, Film, Shuffle, Tv } from 'lucide-react';
import { RubberSegment } from '@/components/micro/RubberSegment';
import { Button } from '@/components/ui/button';
import { getStory } from '@/hooks/useItemStory';
import { CHECKED, GENRES, inMood, pick, pool, rotate, SERVICES, SHOWN, streamsOn, type TonightItem } from '@/lib/tonight';
import { formatMinutes, formatRelativeDate, safeImageUrl } from '@/lib/utils';
import type { ItemStory } from '@/types';

export interface TonightProps {
  groupId: string;
  items: TonightItem[];
  members: { id: string; nickname: string }[];
  /** Open the title in place. Without it, each pick links to its group. */
  onOpen?: (id: string) => void;
}

const KINDS = [{ value: '', label: 'Any' }, { value: 'movie', label: 'Movies' }, { value: 'tv_series', label: 'Series' }];

/** A swipeable row on a phone, five across where there is room. */
const ROW = 'swipe-row -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden';

/** What you feel like, who is here, how long, on what: five titles from the group's own list. */
export function TonightPicks({ groupId, items, members, onOpen }: TonightProps) {
  const [kind, setKind] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [away, setAway] = useState<string[]>([]);
  const [short, setShort] = useState(false);
  const [services, setServices] = useState<string[]>([]);
  // Five others every day, from among the longest waiting; Shuffle moves on from there.
  const [turn, setTurn] = useState(0);
  const [day] = useState(() => Math.floor(Date.now() / 86_400_000));
  const [stories, setStories] = useState<ReadonlyMap<string, ItemStory | null>>(new Map());

  const open = useMemo(() => pool(items, members.filter((m) => !away.includes(m.id)).map((m) => m.id)), [items, members, away]);
  const { fits: all, untagged } = useMemo(() => inMood(open, kind, genres), [open, kind, genres]);
  // Only genres this list has. One that would leave nothing on the table is dimmed, not removed.
  const offered = useMemo(() => GENRES.map((g) => g.label).filter((g) => items.some((i) => i.genres?.includes(g))), [items]);
  const mixed = useMemo(() => new Set(items.map((i) => i.type)).size > 1, [items]);
  const start = all.length ? (day * SHOWN) % Math.min(all.length, CHECKED) : 0;
  const filtering = short || services.length > 0;
  const window_ = rotate(all, start + turn * SHOWN).slice(0, filtering ? CHECKED : SHOWN);

  // Runtime and streaming, only for what is on the table. Cached a week on the device.
  const wanted = window_.flatMap((i) => (i.external_id ? [i.external_id] : []));
  const missing = wanted.filter((id) => !stories.has(id)).join(' ');
  useEffect(() => {
    if (!missing) return;
    let alive = true;
    void Promise.all(missing.split(' ').map(async (id) => [id, await getStory(id)] as const)).then((found) => {
      if (alive) setStories((prev) => new Map([...prev, ...found]));
    });
    return () => { alive = false; };
  }, [missing]);

  const checking = filtering && missing !== '';
  const { picks, unknown } = pick(window_, stories, { short, services });

  return (
    <div className="space-y-4">
      {(mixed || offered.length > 1) && (
        <div className="space-y-2">
          <p className="text-[13px] text-stone-300">What are you in the mood for?</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {mixed && (
              <div className="shrink-0">
                <RubberSegment ariaLabel="Movies or series" options={KINDS} value={kind} onChange={(next) => { setTurn(0); setKind(next); }} />
              </div>
            )}
            {offered.length > 1 && (
              <div role="group" aria-label="Genre" className="swipe-row -mx-4 -my-1 flex scroll-px-4 gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:m-0 sm:contents [&::-webkit-scrollbar]:hidden">
                {offered.map((g) => (
                  <Toggle
                    key={g}
                    on={genres.includes(g)}
                    disabled={!genres.includes(g) && !all.some((i) => i.genres?.includes(g))}
                    onClick={() => { setTurn(0); setGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g])); }}
                  >
                    {g}
                  </Toggle>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div aria-live="polite" aria-busy={checking}>
        {checking ? (
          <ul className={ROW} aria-label="Checking runtimes and services">
            {Array.from({ length: SHOWN }, (_, i) => <li key={i} className="aspect-[2/3] w-32 shrink-0 sm:w-auto rounded-[var(--radius-md)] bg-stone-900 motion-safe:animate-pulse" />)}
          </ul>
        ) : picks.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] border border-stone-800 px-4 py-8 text-center text-sm text-stone-300">
            {open.length === 0
              ? away.length === members.length
                ? 'Nobody is here. Tap a name to bring them back.'
                : 'Someone here has seen, or passed on, everything in this list. Add a title, or tap a name to leave them out.'
              : all.length === 0
              ? <>
                  <p>Nothing here is {[...KINDS.filter((k) => kind && k.value === kind).map((k) => k.label), ...genres].join(' + ')}.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => { setKind(''); setGenres([]); }}>Show everything</Button>
                </>
              : `Nothing fits among the ${window_.length} titles checked. ${all.length > window_.length ? 'Suggest others, or loosen a filter.' : 'Loosen a filter.'}`}
          </div>
        ) : (
          <ul className={ROW}>
            {picks.map((item) => <li key={item.id} className="w-32 min-w-0 shrink-0 snap-start sm:w-auto"><Pick item={item} story={item.external_id ? stories.get(item.external_id) : null} by={members.find((m) => m.id === item.added_by)?.nickname} groupId={groupId} services={services} onOpen={onOpen} /></li>)}
          </ul>
        )}
        {!checking && unknown > 0 && (
          <p className="mt-3 text-[13px] text-stone-400">
            {unknown} {unknown === 1 ? 'title was' : 'titles were'} left out: no {services.length ? 'streaming' : 'runtime'}{short && services.length ? ' or runtime' : ''} information.
          </p>
        )}
      </div>
      {untagged > 0 && (
        <p className="text-[13px] text-stone-400">
          {untagged} {untagged === 1 ? 'title has' : 'titles have'} no genre, so {untagged === 1 ? 'it was' : 'they were'} left out.
        </p>
      )}
      {services.length > 0 && !checking && picks.length > 0 && <p className="text-xs text-stone-400">Streaming in Italy, from JustWatch.</p>}

      <div className="space-y-3 border-t border-white/[0.07] pt-4">
      <div role="group" aria-label="Your streaming services" className="flex flex-wrap items-center gap-2">
        <span className="w-full text-[13px] text-stone-300 sm:mr-1 sm:w-auto" aria-hidden>Streaming on</span>
        {SERVICES.map(({ label }) => (
          <Toggle key={label} on={services.includes(label)} onClick={() => { setTurn(0); setServices((prev) => (prev.includes(label) ? prev.filter((s) => s !== label) : [...prev, label])); }}>
            {label}
          </Toggle>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {members.length > 1 && (
          <div role="group" aria-label="Who's watching?" className="flex max-w-full flex-wrap items-center gap-2">
            <span className="w-full text-[13px] text-stone-300 sm:mr-1 sm:w-auto" aria-hidden>Who&rsquo;s watching?</span>
            {members.map((m) => (
              <Toggle key={m.id} on={!away.includes(m.id)} onClick={() => { setTurn(0); setAway((prev) => (prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id])); }}>
                <span className="max-w-32 truncate">{m.nickname}</span>
              </Toggle>
            ))}
          </div>
        )}
        {members.length > 1 && <span className="hidden h-5 w-px bg-stone-800 sm:block" aria-hidden />}
        <Toggle on={short} onClick={() => { setTurn(0); setShort(!short); }}>Under 2 hours</Toggle>
        {all.length > SHOWN && (
          <Button variant="outline" size="sm" className="gap-1.5 sm:ml-auto" onClick={() => setTurn(turn + 1)}>
            <Shuffle className="h-3.5 w-3.5" aria-hidden /> Suggest others
          </Button>
        )}
      </div>
      </div>
    </div>
  );
}

/** The same on/off look as Multi-select in the archive bar, with a tick so it never rests on shade alone. */
function Toggle({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant={on ? 'secondary' : 'outline'} size="sm" aria-pressed={on} disabled={disabled} onClick={onClick} className={`shrink-0 gap-1.5 border ${on ? 'border-white/15' : 'text-stone-400'}`}>
      {on && <Check className="h-3.5 w-3.5" aria-hidden />}
      {children}
    </Button>
  );
}

function Pick({ item, story, by, groupId, services, onOpen }: { item: TonightItem; story: ItemStory | null | undefined; by?: string; groupId: string; services: string[]; onOpen?: (id: string) => void }) {
  const src = safeImageUrl(item.image_url);
  const Icon = item.type === 'movie' ? Film : Tv;
  const on = streamsOn(story);
  // A series' total would read as tonight's cost, so it says what it is instead.
  const facts = [item.type === 'movie' ? formatMinutes(item.minutes ?? story?.minutes) : 'Series', on.find((s) => services.includes(s)) ?? on[0]].filter(Boolean).join(' · ');
  const body = (
    <>
      <span className="grid aspect-[2/3] place-items-center overflow-hidden rounded-[var(--radius-md)] border border-white/[0.07] bg-stone-900">
        {src
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.04]" />
          : <Icon className="h-7 w-7 text-stone-600" aria-hidden />}
      </span>
      <span className="mt-2 block truncate text-sm font-medium text-stone-100">{item.title}</span>
      <span className="block min-h-[1.125rem] truncate text-[13px] text-stone-300">{facts}</span>
      <span className="line-clamp-2 text-xs text-stone-400" suppressHydrationWarning>{by ? `${by} added it` : 'Added'} {formatRelativeDate(item.created_at).toLowerCase()}</span>
    </>
  );
  const cls = 'group block w-full rounded-[var(--radius-md)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70';
  return onOpen
    ? <button type="button" onClick={() => onOpen(item.id)} className={cls}>{body}</button>
    : <Link href={`/groups/${groupId}?item=${item.id}`} className={cls}>{body}</Link>;
}
