// The outside half of global search. Server-only. One provider call per
// question, kept for a week and shared by everybody. null = no answer (down,
// too slow, quota): never the same thing as "nothing found".

import type { RailWork } from '@/lib/home';
import { MAX_PAGE, matches, realMatches, tidy, type Found, type FoundPerson, type FoundWork, type SearchSource } from '@/lib/search';
import { quotaUsed } from '@/lib/usage/record';
import { fetchJson } from './http';
import { buildTmdbUrl } from './tmdb';

const WEEK = 7 * 24 * 3600;
const yearOf = (date?: string | null) => Number((date ?? '').slice(0, 4)) || null;

/** TMDB answers a search with genre numbers. They have not changed in years. */
const TMDB_GENRES: Record<number, string> = {
  12: 'Adventure', 14: 'Fantasy', 16: 'Animation', 18: 'Drama', 27: 'Horror', 28: 'Action', 35: 'Comedy', 36: 'History', 37: 'Western',
  53: 'Thriller', 80: 'Crime', 99: 'Documentary', 878: 'Sci-Fi', 9648: 'Mystery', 10402: 'Music', 10749: 'Romance', 10751: 'Family',
  10752: 'War', 10759: 'Action', 10762: 'Kids', 10763: 'News', 10764: 'Reality', 10765: 'Sci-Fi', 10766: 'Soap', 10767: 'Talk', 10768: 'War',
};

interface TmdbHit {
  id: number;
  media_type?: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  profile_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  genre_ids?: number[];
  known_for_department?: string;
  known_for?: TmdbHit[];
}

function tmdbWork(hit: TmdbHit, kind: 'movie' | 'tv'): FoundWork | null {
  const title = (hit.title ?? hit.name ?? '').trim();
  if (!title) return null;
  return {
    external_id: `tmdb:${kind}:${hit.id}`,
    type: kind === 'movie' ? 'movie' : 'tv_series',
    title,
    year: yearOf(hit.release_date || hit.first_air_date),
    image: hit.poster_path ? `https://image.tmdb.org/t/p/w342${hit.poster_path}` : null,
    backdrop: hit.backdrop_path ? `https://image.tmdb.org/t/p/w780${hit.backdrop_path}` : null,
    genres: [...new Set((hit.genre_ids ?? []).flatMap((id) => TMDB_GENRES[id] ?? []))],
  };
}

function tmdbPerson(hit: TmdbHit): FoundPerson | null {
  if (!hit.name) return null;
  const works = (hit.known_for ?? []).flatMap((w) => (w.media_type === 'movie' || w.media_type === 'tv' ? tmdbWork(w, w.media_type) ?? [] : []));
  // Empty records, and there are many: no face and nothing they are known for.
  if (works.length === 0 && !hit.profile_path) return null;
  return {
    id: hit.id,
    name: hit.name,
    photo: hit.profile_path ? `https://image.tmdb.org/t/p/w185${hit.profile_path}` : null,
    role: hit.known_for_department ?? '',
    works,
  };
}

async function searchTmdb(source: 'multi' | 'movie' | 'tv_series' | 'person', query: string, page: number): Promise<Found | null> {
  if (!process.env.TMDB_API_KEY) return null;
  const path = source === 'tv_series' ? 'tv' : source;
  const { url, headers } = buildTmdbUrl(`search/${path}?include_adult=false&page=${page}&query=${encodeURIComponent(query)}`);
  const data = await fetchJson<{ results?: TmdbHit[]; total_pages?: number }>(url, headers, 5000, WEEK);
  if (!data?.results) return null;
  const works: FoundWork[] = [];
  const people: FoundPerson[] = [];
  for (const hit of data.results) {
    const kind = path === 'multi' ? hit.media_type : path;
    if (kind === 'person') people.push(...[tmdbPerson(hit)].filter((p) => p !== null));
    else if (kind === 'movie' || kind === 'tv') works.push(...[tmdbWork(hit, kind)].filter((w) => w !== null));
  }
  return { works, people, more: (data.total_pages ?? 1) > page };
}

interface OpenLibraryHit {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
}
const PER_PAGE = 20;

/** `q` reads titles and authors both, so "stephen king" finds his books. */
async function searchBooks(query: string, page: number): Promise<Found | null> {
  const data = await fetchJson<{ docs?: OpenLibraryHit[]; numFound?: number }>(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=${PER_PAGE}&page=${page}&fields=key,title,author_name,first_publish_year,cover_i`,
    { 'User-Agent': 'TheFriendsArchive/1.0 (media catalog autocomplete)' },
    9000,
    WEEK,
  );
  if (!data?.docs) return null;
  const works = data.docs.flatMap((doc): FoundWork[] => {
    const id = doc.key?.match(/OL\w+W/)?.[0];
    if (!id || !doc.title) return [];
    return [{
      external_id: `openlibrary:book:${id}`,
      type: 'book',
      title: doc.title,
      year: doc.first_publish_year ?? null,
      image: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
      genres: [],
      by: (doc.author_name ?? []).slice(0, 3),
    }];
  });
  return { works, people: [], more: (data.numFound ?? 0) > page * PER_PAGE };
}

const rawgImage = (url: string | null | undefined): RailWork['image'] => url?.replace('https://media.rawg.io/media/', 'https://media.rawg.io/media/resize/640/-/') ?? null;

/** RAWG's month is shared by the whole app. The last fifth is kept for adding games to groups. */
async function rawgResting(): Promise<boolean> {
  return ((await quotaUsed('rawg')) ?? 0) > 0.8;
}

interface RawgGame {
  id: number;
  name?: string;
  released?: string | null;
  /** How many RAWG members have it. */
  added?: number;
  background_image?: string | null;
  genres?: { name?: string }[];
  parent_platforms?: { platform?: { name?: string } }[];
}

const rawgWorks = (games: RawgGame[]): FoundWork[] =>
  games.flatMap((g) =>
    g.name
      ? [{
          external_id: `rawg:game:${g.id}`,
          type: 'video_game' as const,
          title: g.name,
          year: yearOf(g.released),
          image: rawgImage(g.background_image),
          backdrop: rawgImage(g.background_image),
          genres: (g.genres ?? []).flatMap((x) => x.name ?? []),
          tags: (g.parent_platforms ?? []).flatMap((p) => p.platform?.name ?? []).slice(0, 3),
        }]
      : [],
  );

const rawg = <T,>(path: string, key: string) => fetchJson<{ results?: T[]; next?: string | null }>(`https://api.rawg.io/api/${path}&key=${key}`, undefined, 8000, WEEK);

async function searchGames(query: string, page: number): Promise<Found | null> {
  const key = process.env.RAWG_API_KEY;
  if (!key || (await rawgResting())) return null;
  const data = await rawg<RawgGame>(`games?search=${encodeURIComponent(query)}&page_size=${PER_PAGE}&page=${page}`, key);
  if (!data?.results) return null;
  // RAWG's own order puts fan games first: the one you typed, then the ones people have.
  const exact = (g: RawgGame) => Number(tidy(g.name ?? '') === query && (g.added ?? 0) > 50);
  const works = rawgWorks([...data.results].sort((a, b) => exact(b) - exact(a) || (b.added ?? 0) - (a.added ?? 0)));
  const real = realMatches(query, works);
  // Once look-alikes had to go, the next page is only more of them.
  return { works: page > 1 ? works.filter((w) => matches(query, w.title)) : real, people: [], more: !!data.next && real.length === works.length };
}

interface RawgCreator {
  id: number;
  name?: string;
  image?: string | null;
  positions?: { name?: string }[];
}

/** The people behind games. A second call, for what they made, only for the one whose whole name you typed. */
async function searchMakers(query: string): Promise<Found | null> {
  const key = process.env.RAWG_API_KEY;
  if (!key || (await rawgResting())) return null;
  const data = await rawg<RawgCreator>(`creators?search=${encodeURIComponent(query)}&page_size=10`, key);
  if (!data?.results) return null;
  const makers = data.results.filter((c) => c.name && matches(query, c.name));
  const exact = makers.find((c) => tidy(c.name!) === query);
  const games = exact ? rawgWorks((await rawg<RawgGame>(`games?creators=${exact.id}&ordering=-added&page_size=12`, key))?.results ?? []) : [];
  return {
    works: games,
    people: makers.map((c) => ({
      id: null,
      name: c.name!,
      photo: rawgImage(c.image),
      role: `Game ${c.positions?.some((p) => p.name === 'director') ? 'director' : c.positions?.[0]?.name ?? 'maker'}`,
      works: c === exact ? games.slice(0, 5) : [],
    })),
    more: false,
  };
}

export async function searchSource(source: SearchSource, query: string, page: number): Promise<Found | null> {
  if (page > MAX_PAGE) return null;
  const found = await (source === 'book' ? searchBooks(query, page) : source === 'video_game' ? searchGames(query, page) : source === 'makers' ? searchMakers(query) : searchTmdb(source, query, page));
  return found && { ...found, more: found.more && page < MAX_PAGE };
}
