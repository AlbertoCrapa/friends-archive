// ============================================================================
// The Home rails: what's new, for every kind of work the app tracks.
//
//   In cinemas now (Italy)     TMDB /movie/now_playing?region=IT
//   New on streaming (Italy)   TMDB /discover/movie per big service, last 5 months
//   Coming soon (Italy)        TMDB /movie/upcoming?region=IT
//   Trending series            TMDB /trending/tv/week
//   New games                  RAWG /games, released in the last 2 months
//   Trending books             Open Library /trending/weekly
//
// Server-side, through fetchJson's cache shared by every user: one upstream call
// per rail per 6 h for the whole app, however many people open Home. Titles stay
// in English (TMDB default), as decided for the whole app.
// ============================================================================

import { nameKey, type Film } from '@/lib/cinemas';
import { fetchJson } from '@/lib/providers/http';
import { buildTmdbUrl } from '@/lib/providers/tmdb';
import type { MediaType } from '@/types';

const SIX_HOURS = 6 * 3600;
const RAIL = 14;

export interface RailWork {
  external_id: string;
  type: MediaType;
  title: string;
  year: number | null;
  image: string | null;
  /** Landscape still, when the provider has one (TMDB backdrops, RAWG art). */
  backdrop?: string | null;
  /** Short facts shown on the card (games: genres, platforms). */
  tags?: string[];
  /** Already yours: the group it is in (search). */
  inGroup?: string;
  /** A score badge (games: Metacritic). */
  badge?: string | null;
  /** ISO day: release date, shown by rails that are an agenda. */
  when?: string | null;
  /** The streaming service it is on (Italy). */
  provider?: { name: string; logo: string } | null;
  /** Recommendations: the title the group loved that led here. */
  because?: string;
}

interface TmdbList {
  results?: Array<{ id: number; title?: string; original_title?: string; name?: string; poster_path?: string | null; backdrop_path?: string | null; release_date?: string; first_air_date?: string }>;
}

async function tmdbResults(path: string) {
  if (!process.env.TMDB_API_KEY) return [];
  const { url, headers } = buildTmdbUrl(path);
  const res = await fetchJson<TmdbList>(url, headers, 4000, SIX_HOURS);
  return (res?.results ?? []).filter((r) => r.poster_path);
}

const toWork = (r: NonNullable<TmdbList['results']>[number], type: 'movie' | 'tv_series'): RailWork => ({
  external_id: `tmdb:${type === 'movie' ? 'movie' : 'tv'}:${r.id}`,
  type,
  title: (r.title ?? r.name ?? '').trim(),
  year: Number((r.release_date ?? r.first_air_date ?? '').slice(0, 4)) || null,
  image: `https://image.tmdb.org/t/p/w342${r.poster_path}`,
  backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w780${r.backdrop_path}` : null,
});

async function tmdb(path: string, type: 'movie' | 'tv_series'): Promise<RailWork[]> {
  return (await tmdbResults(path)).slice(0, RAIL).map((r) => toWork(r, type));
}

/**
 * A cinema's own programme as works that open a sheet, most shown first. Only
 * sure matches: same title (Italian or original), same year give or take one.
 */
export async function onScreen(films: Film[]): Promise<RailWork[]> {
  const key = (s: string | null | undefined) => nameKey(s ?? '').join(' ');
  // "(O.V.) Dune" and "Dune - Atmos" are one film with one original title.
  const byTitle = new Map<string, Film & { count: number }>();
  for (const f of films) {
    const k = key(f.originalTitle ?? f.title);
    if (k) byTitle.set(k, { ...f, count: (byTitle.get(k)?.count ?? 0) + f.shows.length });
  }
  const top = [...byTitle.values()].sort((a, b) => b.count - a.count).slice(0, RAIL);
  const works = await Promise.all(
    top.map(async (f) => {
      const wanted = [key(f.originalTitle), key(f.title)].filter(Boolean);
      const results = await tmdbResults(`search/movie?include_adult=false&query=${encodeURIComponent(f.originalTitle ?? f.title)}`);
      const hit = results.find((r) => {
        const year = Number(r.release_date?.slice(0, 4));
        return [r.title, r.original_title].some((t) => wanted.includes(key(t))) && (!f.year || !year || Math.abs(year - Number(f.year)) <= 1);
      });
      return hit ? toWork(hit, 'movie') : null;
    })
  );
  return [...new Map(works.filter((w) => w !== null).map((w) => [w.external_id, w])).values()];
}

const isoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

export const inCinemasNow = () => tmdb('movie/now_playing?region=IT&page=1', 'movie');

// The big subscription services in Italy (TMDB provider ids).
const SERVICES = [8, 119, 337, 350, 39, 531];

/**
 * New films on each big service, interleaved so no single one fills the rail,
 * each tagged with its service. One discover call per service + one for the
 * logos, all on the 6 h shared cache: ~7 upstream calls per 6 h for everyone.
 */
export async function newOnStreaming(): Promise<RailWork[]> {
  if (!process.env.TMDB_API_KEY) return [];
  const logos = buildTmdbUrl('watch/providers/movie?watch_region=IT');
  const [list, ...perService] = await Promise.all([
    fetchJson<{ results?: Array<{ provider_id: number; provider_name: string; logo_path: string }> }>(logos.url, logos.headers, 4000, 7 * 86_400),
    ...SERVICES.map((id) =>
      tmdb(
        `discover/movie?watch_region=IT&with_watch_providers=${id}&with_watch_monetization_types=flatrate&sort_by=popularity.desc` +
          `&primary_release_date.gte=${isoDay(150)}&primary_release_date.lte=${isoDay(0)}&vote_count.gte=5`,
        'movie'
      )
    ),
  ]);
  const seen = new Set<string>();
  const out: RailWork[] = [];
  for (let rank = 0; rank < RAIL && out.length < RAIL * 2; rank++) {
    perService.forEach((works, i) => {
      const w = works[rank];
      const p = list?.results?.find((r) => r.provider_id === SERVICES[i]);
      if (!w || seen.has(w.external_id)) return;
      seen.add(w.external_id);
      out.push({ ...w, provider: p ? { name: p.provider_name.replace(/^Amazon /, '').replace(/ Plus$/, '+').replace(/^Now TV$/, 'NOW'), logo: `https://image.tmdb.org/t/p/w92${p.logo_path}` } : null });
    });
  }
  return out;
}

/** Films opening in Italian cinemas soon, soonest first. */
export async function comingSoon(): Promise<RailWork[]> {
  if (!process.env.TMDB_API_KEY) return [];
  const today = isoDay(0);
  const pages = await Promise.all(
    [1, 2].map(async (page) => {
      const { url, headers } = buildTmdbUrl(`movie/upcoming?region=IT&page=${page}`);
      return (await fetchJson<TmdbList>(url, headers, 4000, SIX_HOURS))?.results ?? [];
    })
  );
  const seen = new Set<number>();
  return pages
    .flat()
    .filter((r) => r.poster_path && (r.release_date ?? '') > today && !seen.has(r.id) && seen.add(r.id))
    .sort((a, b) => (a.release_date! < b.release_date! ? -1 : 1))
    .slice(0, 20)
    .map((r) => ({
      external_id: `tmdb:movie:${r.id}`,
      type: 'movie' as const,
      title: (r.title ?? '').trim(),
      year: Number(r.release_date!.slice(0, 4)),
      image: `https://image.tmdb.org/t/p/w342${r.poster_path}`,
      backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w780${r.backdrop_path}` : null,
      when: r.release_date!,
    }));
}

export const trendingSeries = () => tmdb('trending/tv/week', 'tv_series');

const PLATFORM_SHORT: Record<string, string> = { PlayStation: 'PS', Xbox: 'Xbox', Nintendo: 'Switch', 'Apple Macintosh': 'Mac', Linux: 'Linux', iOS: 'iOS', Android: 'Android', PC: 'PC', Web: 'Web' };

export async function newGames(): Promise<RailWork[]> {
  const key = process.env.RAWG_API_KEY;
  if (!key) return [];
  // RAWG's free key is 20k calls a MONTH — a 6 h cache makes this rail ~120 of them.
  const res = await fetchJson<{
    results?: Array<{
      id: number; name: string; released?: string; background_image?: string | null; metacritic?: number | null;
      genres?: { name: string }[]; parent_platforms?: { platform: { name: string } }[];
    }>;
  }>(
    `https://api.rawg.io/api/games?key=${key}&dates=${isoDay(60)},${isoDay(0)}&ordering=-added&page_size=${RAIL}`,
    undefined, 5000, SIX_HOURS
  );
  return (res?.results ?? []).map((g) => ({
    external_id: `rawg:game:${g.id}`,
    type: 'video_game' as const,
    title: g.name,
    year: Number(g.released?.slice(0, 4)) || null,
    image: g.background_image ?? null,
    backdrop: g.background_image ?? null,
    tags: [
      ...(g.genres ?? []).slice(0, 2).map((x) => x.name),
      (g.parent_platforms ?? []).map((p) => PLATFORM_SHORT[p.platform.name] ?? p.platform.name).slice(0, 4).join(' · '),
    ].filter(Boolean),
    badge: g.metacritic ? String(g.metacritic) : null,
  }));
}

export async function trendingBooks(): Promise<RailWork[]> {
  const res = await fetchJson<{ works?: Array<{ key: string; title: string; cover_i?: number; first_publish_year?: number }> }>(
    `https://openlibrary.org/trending/weekly.json?limit=${RAIL + 6}`,
    { 'User-Agent': 'TheFriendsArchive/1.0 (home rails)' }, 8000, SIX_HOURS
  );
  return (res?.works ?? [])
    .filter((w) => w.cover_i && /^\/works\/OL\d+W$/.test(w.key))
    .slice(0, RAIL)
    .map((w) => ({
      external_id: `openlibrary:book:${w.key.split('/').pop()}`,
      type: 'book' as const,
      title: w.title,
      year: w.first_publish_year ?? null,
      image: `https://covers.openlibrary.org/b/id/${w.cover_i}-M.jpg`,
    }));
}

// ── "Recommended for this group" ────────────────────────────────────────────
// TMDB's own recommendations for the titles the group rated highest, then its
// newest, pooled: a work suggested by several of them, and near the top of a
// loved one's list, ranks first. Anything the group already has is left out.
// No AI, no profile of anyone: only the stars on the group's own titles.
// ponytail: movies & series only; games/books would need RAWG "suggested" (paid) or Open Library subjects.

const SOURCES = 15;
/** One sitting's worth on the rail; its refresh button moves to the next set. */
export const REC_SET = RAIL;
/** How many sets a group can go through: wide, but it ends. */
const REC_SETS = 10;

export interface RatedTitle {
  external_id: string;
  title: string;
  /** Every member's stars on it, 1–5. */
  ratings: number[];
}

/**
 * Which titles speak for the group, loudest first. An unrated one counts 1; each
 * star above three adds one and each below takes one away, so a title two friends
 * loved outweighs one friend's, and one the group disliked suggests nothing.
 * Expects the newest first, and keeps that order between equals.
 */
export function tasteOf(items: RatedTitle[]) {
  return items
    .map((item) => ({ ...item, weight: Math.min(5, item.ratings.reduce((sum, stars) => sum + stars - 3, 1)) }))
    .filter((item) => item.weight > 0 && /^tmdb:(movie|tv):\d+$/.test(item.external_id))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, SOURCES);
}

export async function recommendFor(items: RatedTitle[]): Promise<RailWork[]> {
  if (!process.env.TMDB_API_KEY) return [];
  const have = new Set(items.map((item) => item.external_id));
  const sources = tasteOf(items);
  // A small group has few titles to go by: read a second page of each, so
  // refreshing has somewhere to go. Never more than ~15 calls, cached a day.
  const pages = sources.length < 8 ? [1, 2] : [1];
  const lists = await Promise.all(
    sources.flatMap((source) => pages.map(async (page) => {
      const [, kind, num] = source.external_id.split(':');
      const { url, headers } = buildTmdbUrl(`${kind}/${num}/recommendations?page=${page}`);
      const res = await fetchJson<TmdbList>(url, headers, 4000, 24 * 3600);
      return (res?.results ?? []).slice(0, 20).map((r, i) => ({ r, kind, rank: (page - 1) * 20 + i, source }));
    }))
  );

  const scored = new Map<string, { work: RailWork; score: number; led: number }>();
  for (const list of lists) {
    for (const { r, kind, rank, source } of list) {
      const external_id = `tmdb:${kind}:${r.id}`;
      if (have.has(external_id) || !r.poster_path) continue;
      const entry = scored.get(external_id) ?? {
        score: 0,
        led: 0,
        work: {
          external_id,
          type: kind === 'movie' ? ('movie' as const) : ('tv_series' as const),
          title: (r.title ?? r.name ?? '').trim(),
          year: Number((r.release_date ?? r.first_air_date ?? '').slice(0, 4)) || null,
          image: `https://image.tmdb.org/t/p/w342${r.poster_path}`,
        },
      };
      const push = source.weight / (rank + 1);
      entry.score += push + 1; // being suggested at all counts most
      if (source.weight > 1 && push > entry.led) {
        entry.led = push;
        entry.work.because = source.title;
      }
      scored.set(external_id, entry);
    }
  }
  return [...scored.values()].sort((a, b) => b.score - a.score).slice(0, REC_SET * REC_SETS).map((e) => e.work);
}
