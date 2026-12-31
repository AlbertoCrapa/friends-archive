'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Skeleton } from '@/components/ui/skeleton';
import { PeekLink } from '@/components/ui/peek-link';
import { Rail, WorkTile } from '@/components/features/home/Rail';
import { RailSkeleton } from '@/components/features/home/RailSkeleton';
import { TitleSheet, useAddWork, type SheetGroup } from '@/components/features/home/TitleSheet';
import { useOffline } from '@/lib/offline';
import { MIN_QUERY, authorsIn, findOwn, matches, mergePeople, sectionOrder, type Found, type FoundPerson, type FoundWork, type OwnTitle, type SearchKind, type SearchSource } from '@/lib/search';
import { Filters, KINDS, KindTiles } from './Filters';
import { searchLimit, searchWait, useSearch, useSearching } from './useSearch';

const LABEL = Object.fromEntries(KINDS.map((k) => [k.value, k.label])) as Record<SearchKind, string>;
const OWN_FIRST = 3;

interface Followed { id: number; name: string; photo: string | null }

const recentKey = (userId: string) => `fa:searches:${userId}`;
function readRecent(userId: string): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(recentKey(userId)) ?? '[]');
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}
function saveRecent(userId: string, list: string[]) {
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(list));
  } catch {
    // no storage: nothing to remember
  }
}

/**
 * Search everything from one place. While you type it looks only at the titles
 * and people you already have; Enter asks the outside sources (useSearch).
 * The words and the tab live in the address, so Back and a shared link work.
 */
export function SearchPage({ own, groups, userId, followed }: { own: OwnTitle[]; groups: SheetGroup[]; userId: string; followed: Followed[] }) {
  const params = useSearchParams();
  const asked = params.get('q') ?? '';
  const kind = KINDS.find((k) => k.value === params.get('in'))?.value ?? 'all';
  const offline = useOffline();

  const [typed, setTyped] = useState(asked);
  // The address changed under us (a link, a recent search): the field follows.
  const [last, setLast] = useState(asked);
  if (asked !== last) {
    setLast(asked);
    setTyped(asked);
  }

  function go(q: string, to: SearchKind = kind) {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (to !== 'all') next.set('in', to);
    // Replaced, not added: one Back leaves Search, however much you looked for.
    // null, not the state we have: Next only follows an address change that is not its own.
    window.history.replaceState(null, '', `/search${next.size ? `?${next}` : ''}`);
  }
  function submit(q: string, to: SearchKind = kind) {
    const words = q.trim();
    if (words.length < MIN_QUERY) return;
    setTyped(words);
    // Enter ten times is one search: the last words wait for the one on its way.
    if (searchLimit(userId, words)) return;
    const wait = searchWait(words);
    setHeld(wait > 0 ? { words, to, wait } : null);
    if (wait > 0) return;
    saveRecent(userId, [words, ...readRecent(userId).filter((r) => r.toLowerCase() !== words.toLowerCase())].slice(0, 8));
    go(words, to);
  }

  const [held, setHeld] = useState<{ words: string; to: SearchKind; wait: number } | null>(null);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => submit(held.words, held.to), held.wait);
    return () => clearTimeout(timer);
    // Only a new wait starts a new clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);
  const searching = useSearching(asked);

  const words = typed.trim();
  // Words changed since Enter: the outside answers are not about them any more.
  const everywhere = asked !== '' && words === asked;
  // Until when new searches outside are closed. Your own titles never are.
  const [limit, setLimit] = useState(0);
  useEffect(() => {
    const check = () => setLimit(words.length < MIN_QUERY ? 0 : searchLimit(userId, words));
    check();
    const timer = setInterval(check, 20_000);
    return () => clearInterval(timer);
  }, [words, userId, searching]);
  const busy = held !== null || (everywhere && searching);

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <h1 className="page-title">Search</h1>
        <form
          role="search"
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit(typed);
            // The phone's keyboard gets out of the way of the answers.
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
            <Input
              id="global-search"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              autoFocus={!asked}
              maxLength={100}
              aria-label="Search everything"
              placeholder="A title or a name"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setHeld(null);
                if (!e.target.value) go('');
              }}
              className="h-12 pl-11 pr-11 text-base [&::-webkit-search-cancel-button]:hidden"
            />
            {typed && (
              <button type="button" onClick={() => { go(''); setTyped(''); document.getElementById('global-search')?.focus(); }} aria-label="Clear search" className="absolute right-0 top-0 grid h-12 w-11 cursor-pointer place-items-center text-stone-400 hover:text-stone-100">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Button type="submit" className="relative h-12 px-5" disabled={words.length < MIN_QUERY || offline || everywhere || held !== null || limit > 0} aria-busy={busy}>
            <span className={busy ? 'opacity-0' : ''}>Search</span>
            {busy && <Spinner className="absolute h-4 w-4" />}
          </Button>
        </form>
        <KindTiles value={kind} onChange={(to) => go(asked, to)} />
      </div>

      {words ? (
        <Results key={`${everywhere ? asked : ''}|${kind}`} words={words} everywhere={everywhere && limit === 0} limit={limit} kind={kind} own={own} groups={groups} userId={userId} followed={followed} offline={offline} onKind={(to) => { go(asked, to); window.scrollTo({ top: 0 }); }} onSearch={submit} />
      ) : (
        <Start userId={userId} followed={followed} onSearch={submit} />
      )}
    </div>
  );
}

/** Before a word is typed: what you looked for last, and who you follow. */
function Start({ userId, followed, onSearch }: { userId: string; followed: Followed[]; onSearch: (q: string) => void }) {
  const [recent, setRecent] = useState<string[]>([]);
  // After the first paint: the server cannot know them.
  useEffect(() => setRecent(readRecent(userId)), [userId]);
  return (
    <div className="space-y-8">
      {recent.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold tracking-tight text-stone-50">Recent</h2>
            <Button variant="ghost" size="sm" onClick={() => { saveRecent(userId, []); setRecent([]); }}>Clear</Button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <li key={r}><Button variant="outline" size="sm" className="min-h-11 max-w-[70vw] sm:min-h-9" onClick={() => onSearch(r)}><span className="truncate">{r}</span></Button></li>
            ))}
          </ul>
        </section>
      )}
      {followed.length > 0 && (
        <Section title="People you follow">
          <PeopleList people={followed.slice(0, 12).map(asPerson)} />
        </Section>
      )}
      {recent.length === 0 && followed.length === 0 && (
        <p className="max-w-md text-[15px] leading-relaxed text-stone-400">Films, series, games, books and the people who make them. Titles in your groups show as you type.</p>
      )}
    </div>
  );
}

const asPerson = (p: Followed): FoundPerson => ({ id: p.id, name: p.name, photo: p.photo, role: 'You follow them', works: [] });

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight text-stone-50">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Results({ words, everywhere, limit, kind, own, groups, userId, followed, offline, onKind, onSearch }: {
  words: string; everywhere: boolean; limit: number; kind: SearchKind; own: OwnTitle[]; groups: SheetGroup[]; userId: string; followed: Followed[]; offline: boolean;
  onKind: (to: SearchKind) => void; onSearch: (q: string, to?: SearchKind) => void;
}) {
  const { get, person, wanted, ask } = useSearch(everywhere ? words : '', kind, !offline, userId);
  const [open, setOpen] = useState<FoundWork | null>(null);
  const [allOwn, setAllOwn] = useState(false);
  const addWork = useAddWork(userId);

  const mine = useMemo(() => (kind === 'person' ? [] : findOwn(words, own).filter((t) => kind === 'all' || t.type === kind)), [words, own, kind]);
  const inGroup = useMemo(() => new Map(own.flatMap((t) => (t.external_id ? [[t.external_id, t.groupName]] : []))), [own]);
  const known = kind === 'all' || kind === 'person' ? followed.filter((p) => matches(words, p.name)).map(asPerson) : [];

  const read = (source: SearchSource, page = 1): Found | null => {
    const answer = get(source, page);
    return answer && typeof answer === 'object' ? answer : null;
  };
  const failed = wanted.filter((s) => get(s) === 'failed');
  const waiting = everywhere && !offline && wanted.some((s) => get(s) === undefined || get(s) === 'loading');
  const mark = (works: FoundWork[]) => works.map((w) => ({ ...w, inGroup: inGroup.get(w.external_id) }));

  const multi = read('multi');
  const books = read('book')?.works ?? [];
  const people = mergePeople([
    ...(multi?.people ?? []).map((p) => (known.some((k) => k.id === p.id) ? { ...p, role: 'You follow them' } : p)),
    ...known.filter((k) => !multi?.people.some((p) => p.id === k.id)),
    ...(read('makers')?.people ?? []),
    ...(everywhere && (kind === 'all' || kind === 'person') ? authorsIn(words, books) : []),
  ]);

  let outside: ReactNode = null;
  if (!everywhere) {
    outside = (
      <>
        {known.length > 0 && <Section title="People you follow"><PeopleList people={known} /></Section>}
        {mine.length === 0 && known.length === 0 && <p className="text-[15px] text-stone-400">{kind === 'person' ? 'Nobody you follow has that name.' : 'Not in your groups yet.'}</p>}
        {!offline && words.length >= MIN_QUERY && (
          <div className="space-y-3">
          <Button variant="secondary" size="lg" className="max-w-full" disabled={limit > 0} onClick={() => onSearch(words)}><Search /> <span className="truncate">Search everywhere for “{words}”</span></Button>
          {limit > 0 && (
            <p role="status" className="max-w-lg text-[15px] leading-relaxed text-stone-300">
              Searching everywhere is limited for now, so the free services we use are not overloaded. It opens again {openAgain(limit)}. Titles in your groups still show as you type.
            </p>
          )}
          </div>
        )}
      </>
    );
  } else if (kind === 'all') {
    const games = read(person ? 'makers' : 'video_game')?.works ?? [];
    // Films and games both decide which section leads: wait for the two, so nothing jumps.
    const ready = (['multi', person ? 'makers' : 'video_game'] as const).every((s) => get(s) === 'failed' || read(s));
    const works = { movie: multi?.works.filter((w) => w.type === 'movie') ?? [], tv_series: multi?.works.filter((w) => w.type === 'tv_series') ?? [], video_game: games, book: books };
    const seeAll = (to: SearchKind) => <Button variant="ghost" size="sm" onClick={() => onKind(to)}>See all</Button>;
    outside = (
      <>
        {ready
          ? sectionOrder(words, multi, games).map((k) => {
              if (k === 'person') return people.length > 0 && <Section key={k} title="People" action={people.length > 3 && seeAll(k)}><PeopleList people={people.slice(0, person ? 1 : 3)} onOpen={setOpen} onBooks={(name) => onSearch(name, 'book')} onMaker={(name) => onSearch(name, 'person')} /></Section>;
              return works[k].length > 0 && <Rail key={k} title={LABEL[k]} works={mark(works[k].slice(0, 12))} variant={k === 'video_game' ? 'wide' : k === 'book' ? 'book' : 'poster'} groups={groups} userId={userId} action={!person && seeAll(k)} />;
            })
          : <><RailSkeleton /><RailSkeleton variant="wide" /></>}
        {ready && waiting && <RailSkeleton title="Books" variant="book" />}
      </>
    );
  } else if (kind === 'person') {
    const more = morePages('person', get, read, multi?.more ?? false);
    const list = mergePeople([...people, ...more.found.flatMap((f) => f.people)]).filter((p, i, all) => p.id === null || all.findIndex((x) => x.id === p.id) === i);
    outside = waiting && list.length === 0
      ? <div className="grid gap-3 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-[var(--radius-lg,14px)]" />)}</div>
      : <><PeopleBrowser people={list} onOpen={setOpen} onBooks={(name) => onSearch(name, 'book')} onMaker={(name) => onSearch(name, 'person')} /><More {...more} onMore={() => ask('person', more.next)} /></>;
  } else {
    const paged = kind === 'book' || kind === 'video_game';
    const first = paged ? read(kind) : multi;
    // Films and series start from the mixed answer: their own pages come only with "Show more".
    const more = morePages(kind, get, read, first?.more ?? false, paged ? 2 : 1);
    const seen = new Set<string>();
    const list = [...(first?.works ?? []), ...more.found.flatMap((f) => f.works)].filter((w) => w.type === kind && !seen.has(w.external_id) && seen.add(w.external_id));
    outside = waiting
      ? <RailSkeleton variant={kind === 'video_game' ? 'wide' : kind === 'book' ? 'book' : 'poster'} />
      : <><WorkBrowser works={mark(list)} kind={kind} groups={groups} onOpen={setOpen} onAdd={addWork} /><More {...more} onMore={() => ask(kind, more.next)} /></>;
  }

  const works = kind === 'all' ? [...(multi?.works ?? []), ...books, ...(read('video_game')?.works ?? [])].length : 0;
  const nothing = everywhere && kind === 'all' && !waiting && failed.length === 0 && works === 0 && people.length === 0;

  return (
    <div className="space-y-9">
      {mine.length > 0 && (
        <Section title="In your groups" action={mine.length > OWN_FIRST && <Button variant="ghost" size="sm" onClick={() => setAllOwn((v) => !v)}>{allOwn ? 'Show less' : `Show all ${mine.length}`}</Button>}>
          <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {(allOwn ? mine : mine.slice(0, OWN_FIRST)).map((t) => (
              <li key={t.id}>
                <Link href={`/groups/${t.groupId}?item=${t.id}`} className="-mx-2 flex items-center gap-3 rounded-[var(--radius-md)] p-2 transition-colors hover:bg-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70">
                  <Thumb src={t.image} className="h-14 w-10" />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium text-stone-100">{t.title}</span>
                    <span className="block truncate text-[13px] text-stone-400">In {t.groupName}{t.by && `, by ${t.by}`}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {offline && <p className="text-[15px] text-stone-400">You are offline: only the titles in your groups and the people you follow are searched.</p>}
      {(!offline || !everywhere || multi) && outside}
      {!offline && failed.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[15px] text-stone-300">{failedNames(failed)} did not answer.</p>
          <Button variant="secondary" size="sm" onClick={() => failed.forEach((s) => ask(s))}>Try again</Button>
        </div>
      )}
      {nothing && <p className="text-[15px] text-stone-400">Nothing called “{words}”. Check the spelling, or try fewer words.</p>}
      <TitleSheet work={open} onClose={() => setOpen(null)} groups={groups} onAdd={addWork} />
    </div>
  );
}

function openAgain(at: number): string {
  const minutes = Math.ceil((at - Date.now()) / 60_000);
  if (minutes <= 60) return `in ${Math.max(1, minutes)} minute${minutes > 1 ? 's' : ''}`;
  const time = new Date(at);
  return `${time.getDate() === new Date().getDate() ? 'today' : 'tomorrow'} at ${time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

const failedNames = (sources: SearchSource[]) =>
  sources.map((s) => (s === 'book' ? 'Books' : s === 'video_game' ? 'Games' : s === 'makers' ? 'Game makers' : 'Films, series and people')).join(' and ');

/** The pages asked for with "Show more", in order, and whether there is a next one. */
function morePages(source: SearchSource, get: ReturnType<typeof useSearch>['get'], read: (s: SearchSource, page: number) => Found | null, firstHasMore: boolean, from = 1) {
  const found: Found[] = [];
  let next = from;
  for (let f = read(source, next); f; f = read(source, next)) {
    found.push(f);
    next += 1;
  }
  return { found, next, has: found.at(-1)?.more ?? firstHasMore, loading: get(source, next) === 'loading', failed: next > 1 && get(source, next) === 'failed' };
}

function More({ has, loading, failed, onMore }: { has: boolean; loading: boolean; failed: boolean; onMore: () => void }) {
  if (!has) return null;
  return <div className="flex justify-center"><Button variant="secondary" disabled={loading} onClick={onMore}>{loading ? 'Loading' : failed ? 'No answer. Try again' : 'Show more'}</Button></div>;
}

function Thumb({ src, className }: { src: string | null; className: string }) {
  return (
    <span className={`block shrink-0 overflow-hidden rounded-[var(--radius-sm)] border border-white/[0.06] bg-stone-800 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />}
    </span>
  );
}

const option = (value: string) => ({ value, label: value });
const some = (chosen: string[], has: string[]) => chosen.length === 0 || has.some((h) => chosen.includes(h));

/** One kind, as a wall, with filters over what is on screen: they never ask anybody. */
function WorkBrowser({ works, kind, groups, onOpen, onAdd }: { works: FoundWork[]; kind: Exclude<SearchKind, 'all' | 'person'>; groups: SheetGroup[]; onOpen: (w: FoundWork) => void; onAdd: (w: FoundWork, g: SheetGroup) => void }) {
  const [years, setYears] = useState<string[]>([]);
  const [genre, setGenre] = useState<string[]>([]);
  const [platform, setPlatform] = useState<string[]>([]);
  const [[sort], setSort] = useState<string[]>(['best']);
  const decade = (w: FoundWork) => (w.year ? `${Math.floor(w.year / 10) * 10}` : '');
  const uniq = (list: string[]) => [...new Set(list.filter(Boolean))].sort();
  const decades = uniq(works.map(decade)).reverse();
  const genres = uniq(works.flatMap((w) => w.genres));
  const platforms = kind === 'video_game' ? uniq(works.flatMap((w) => w.tags ?? [])) : [];
  const shown = works.filter((w) => some(years, [decade(w)]) && some(genre, w.genres) && some(platform, w.tags ?? []));
  if (sort !== 'best') shown.sort((a, b) => (sort === 'new' ? (b.year ?? 0) - (a.year ?? 0) : (a.year ?? 9999) - (b.year ?? 9999)));
  const variant = kind === 'video_game' ? 'wide' : 'poster';
  if (works.length === 0) return <p className="text-[15px] text-stone-400">No {LABEL[kind].toLowerCase()} by that name.</p>;

  return (
    <Section title={LABEL[kind]}>
      {works.length > 1 && (
        <Filters
          count={shown.length === works.length ? `${works.length} found` : `${shown.length} of ${works.length}`}
          groups={[
            { label: 'Order', one: true, chosen: [sort], onChange: setSort, options: [{ value: 'best', label: 'Best match' }, { value: 'new', label: 'Newest' }, { value: 'old', label: 'Oldest' }] },
            { label: 'Years', chosen: years, onChange: setYears, options: decades.map((d) => ({ value: d, label: `${d}s` })) },
            { label: 'Genre', chosen: genre, onChange: setGenre, options: genres.map(option) },
            { label: 'Plays on', chosen: platform, onChange: setPlatform, options: platforms.map(option) },
          ]}
        />
      )}
      {shown.length === 0 ? (
        <p className="text-[15px] text-stone-400">None with these filters.</p>
      ) : (
        <ul className={variant === 'wide' ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6'}>
          {shown.map((w) => (
            <li key={w.external_id} className="relative">
              <WorkTile work={w} variant={variant} groups={groups} onOpen={() => onOpen(w)} onAdd={(g) => onAdd(w, g)} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const ROLE: Record<string, string> = { Acting: 'Actor', Directing: 'Director', Writing: 'Writer', Production: 'Producer', Sound: 'Music and sound', Camera: 'Camera', Editing: 'Editor' };
const roleOf = (p: FoundPerson) => ROLE[p.role] ?? p.role;

function PeopleBrowser({ people, onOpen, onBooks, onMaker }: { people: FoundPerson[]; onOpen: (w: FoundWork) => void; onBooks: (name: string) => void; onMaker: (name: string) => void }) {
  const [role, setRole] = useState<string[]>([]);
  const roles = [...new Set(people.map(roleOf).filter(Boolean))].sort();
  const shown = people.filter((p) => some(role, [roleOf(p)]));
  if (people.length === 0) return <p className="text-[15px] text-stone-400">Nobody by that name.</p>;
  return (
    <Section title="People">
      <Filters count={shown.length === people.length ? `${people.length} found` : `${shown.length} of ${people.length}`} groups={[{ label: 'What they do', chosen: role, onChange: setRole, options: roles.map(option) }]} />
      <PeopleList people={shown} onOpen={onOpen} onBooks={onBooks} onMaker={onMaker} />
    </Section>
  );
}

/** A face, and beside it what they are known for: each title opens on its own. */
function PeopleList({ people, onOpen, onBooks, onMaker }: { people: FoundPerson[]; onOpen?: (w: FoundWork) => void; onBooks?: (name: string) => void; onMaker?: (name: string) => void }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {people.map((p) => {
        const face = (
          <>
            <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border border-stone-800 bg-stone-800 text-sm text-stone-300">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.photo ? <img src={p.photo} alt="" loading="lazy" className="h-full w-full object-cover" /> : p.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-stone-50">{p.name}</span>
              <span className="block truncate text-[13px] text-stone-400">{roleOf(p)}</span>
            </span>
          </>
        );
        const row = 'flex min-w-0 items-center gap-3 rounded-[var(--radius-md)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70';
        const posters = p.works.filter((w) => w.image).slice(0, 5);
        const names = posters.length > 0 ? [] : p.works.slice(0, 4);
        return (
          <li key={`${p.id}${p.name}`} className="space-y-3 rounded-[var(--radius-lg,14px)] border border-white/[0.07] bg-stone-900 p-3 sm:p-4">
            {p.id !== null ? (
              <PeekLink href={`/people/${p.id}`} peek={{ title: p.name, image: p.photo }} className={`${row} hover:opacity-85`}>{face}</PeekLink>
            ) : p.role === 'Author' && onBooks ? (
              <button type="button" onClick={() => onBooks(p.name)} aria-label={`Books by ${p.name}`} className={`${row} w-full cursor-pointer hover:opacity-85`}>{face}</button>
            ) : p.works.length === 0 && onMaker ? (
              <button type="button" onClick={() => onMaker(p.name)} aria-label={`Games by ${p.name}`} className={`${row} w-full cursor-pointer hover:opacity-85`}>{face}</button>
            ) : (
              <div className={row}>{face}</div>
            )}
            {onOpen && posters.length > 0 && (
              <ul className="flex gap-2">
                {posters.map((w) => (
                  <li key={w.external_id} className="w-16 min-w-0">
                    <button type="button" onClick={() => onOpen(w)} aria-label={`Open ${w.title}`} title={w.title} className="block w-full cursor-pointer rounded-[var(--radius-sm)] transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70">
                      <Thumb src={w.image} className="aspect-[2/3] w-full" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {onOpen && names.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {names.map((w) => (
                  <li key={w.external_id} className="max-w-full"><Button variant="outline" size="sm" className="max-w-full" onClick={() => onOpen(w)}><span className="truncate">{w.title}</span></Button></li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
