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
  /** A score badge (games: Metacritic). */
  badge?: string | null;
  /** ISO day: release date, shown by rails that are an agenda. */
  when?: string | null;
  /** The streaming service it is on (Italy). */
  provider?: { name: string; logo: string } | null;
}

interface TmdbList {
  results?: Array<{ id: number; title?: string; name?: string; poster_path?: string | null; backdrop_path?: string | null; release_date?: string; first_air_date?: string }>;
}

async function tmdb(path: string, type: 'movie' | 'tv_series'): Promise<RailWork[]> {
  if (!process.env.TMDB_API_KEY) return [];
  const { url, headers } = buildTmdbUrl(path);
  const res = await fetchJson<TmdbList>(url, headers, 4000, SIX_HOURS);
  return (res?.results ?? [])
    .filter((r) => r.poster_path)
    .slice(0, RAIL)
    .map((r) => ({
      external_id: `tmdb:${type === 'movie' ? 'movie' : 'tv'}:${r.id}`,
      type,
      title: (r.title ?? r.name ?? '').trim(),
      year: Number((r.release_date ?? r.first_air_date ?? '').slice(0, 4)) || null,
      image: `https://image.tmdb.org/t/p/w342${r.poster_path}`,
      backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w780${r.backdrop_path}` : null,
    }));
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
    { 'User-Agent': 'TheFriendArchive/1.0 (home rails)' }, 8000, SIX_HOURS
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
// TMDB's own recommendations for the group's newest titles, pooled: a work
// suggested by several of them, and near the top of each list, ranks first.
// Anything the group already has is left out. No AI, no profile of anyone.
// ponytail: movies & series only; games/books would need RAWG "suggested" (paid) or Open Library subjects.

const SOURCES = 15;

export async function recommendFor(externalIds: string[]): Promise<RailWork[]> {
  if (!process.env.TMDB_API_KEY) return [];
  const have = new Set(externalIds);
  const sources = externalIds.filter((id) => /^tmdb:(movie|tv):\d+$/.test(id)).slice(0, SOURCES);
  const lists = await Promise.all(
    sources.map(async (id) => {
      const [, kind, num] = id.split(':');
      const { url, headers } = buildTmdbUrl(`${kind}/${num}/recommendations`);
      const res = await fetchJson<TmdbList>(url, headers, 4000, 24 * 3600);
      return (res?.results ?? []).slice(0, 20).map((r, rank) => ({ r, kind, rank }));
    })
  );

  const scored = new Map<string, { work: RailWork; score: number }>();
  for (const list of lists) {
    for (const { r, kind, rank } of list) {
      const external_id = `tmdb:${kind}:${r.id}`;
      if (have.has(external_id) || !r.poster_path) continue;
      const entry = scored.get(external_id) ?? {
        score: 0,
        work: {
          external_id,
          type: kind === 'movie' ? ('movie' as const) : ('tv_series' as const),
          title: (r.title ?? r.name ?? '').trim(),
          year: Number((r.release_date ?? r.first_air_date ?? '').slice(0, 4)) || null,
          image: `https://image.tmdb.org/t/p/w342${r.poster_path}`,
        },
      };
      entry.score += 1 / (rank + 1) + 1; // being suggested at all counts most
      scored.set(external_id, entry);
    }
  }
  return [...scored.values()].sort((a, b) => b.score - a.score).slice(0, RAIL).map((e) => e.work);
}
