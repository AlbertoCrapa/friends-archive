// What critics and audiences make of one TMDB title, stitched from:
//   TMDB     → the IMDb and Wikidata ids, and its members' reviews
//   OMDb     → IMDb, Rotten Tomatoes, Metacritic, awards (free key: 1,000 calls/day)
//   Wikidata → the title's exact page on Rotten Tomatoes and Metacritic
// Everything is cached a week on the server and shared by every user, and the
// sheet keeps its own copy on the device, so the daily cap is far away.
//
// Critics' own words are not here: Rotten Tomatoes and Metacritic license them.
// We show their scores and link to the page where the reviews are.

import { fetchJson } from '@/lib/providers/http';
import { buildTmdbUrl } from '@/lib/providers/tmdb';
import { plainText, trimSynopsis } from '@/lib/providers/story';

const WEEK = 7 * 24 * 3600;
const UA = { 'User-Agent': 'TheFriendsArchive/1.0 (critics links)' };

export interface Rating {
  source: 'IMDb' | 'Rotten Tomatoes' | 'Metacritic';
  /** As the source writes it: "8.4", "92%", "79". */
  value: string;
  /** How many people voted, when the source says. */
  votes?: number;
  url?: string;
}

export interface Review {
  author: string;
  /** Out of 10. */
  rating: number;
  text: string;
  url: string;
}

export interface Critics {
  ratings: Rating[];
  awards?: string;
  reviews: Review[];
}

interface TmdbReview {
  author?: string;
  content?: string;
  url?: string;
  author_details?: { rating?: number | null };
}

type Claims = Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]>;

const none = (): Critics => ({ ratings: [], reviews: [] });

/** A few rated ones, long enough to say something and short enough to read here. */
export function pickReviews(found: TmdbReview[] | undefined): Review[] {
  const out: Review[] = [];
  for (const r of found ?? []) {
    const rating = r.author_details?.rating;
    // Bare addresses are the author promoting their own site.
    const text = plainText(r.content?.replace(/^.*https?:\/\/\S+.*$/gm, '').replace(/[*_]{1,3}/g, ''));
    if (!r.author || typeof rating !== 'number' || !text || text.length < 80) continue;
    if (!r.url?.startsWith('https://www.themoviedb.org/')) continue;
    out.push({ author: r.author, rating, text: trimSynopsis(text.replace(/\s*\n\s*/g, ' '), 320)!, url: r.url });
    if (out.length === 3) break;
  }
  return out;
}

export async function criticsFor(externalId: string): Promise<Critics> {
  const m = /^tmdb:(movie|tv):(\d+)$/.exec(externalId);
  if (!m || !process.env.TMDB_API_KEY) return none();

  const { url, headers } = buildTmdbUrl(`${m[1]}/${m[2]}?append_to_response=external_ids,reviews`);
  const title = await fetchJson<{
    external_ids?: { imdb_id?: string | null; wikidata_id?: string | null };
    reviews?: { results?: TmdbReview[] };
  }>(url, headers, 4000, WEEK);
  if (!title) return none();

  const reviews = pickReviews(title.reviews?.results);
  const imdb = title.external_ids?.imdb_id;
  const wikidata = title.external_ids?.wikidata_id;
  const key = process.env.OMDB_API_KEY;
  if (!key || !imdb || !/^tt\d+$/.test(imdb)) return { ratings: [], reviews };

  const [omdb, entity] = await Promise.all([
    fetchJson<{ Response?: string; Ratings?: { Source: string; Value: string }[]; imdbVotes?: string; Awards?: string }>(
      `https://www.omdbapi.com/?i=${imdb}&apikey=${key}`, undefined, 5000, WEEK
    ),
    wikidata && /^Q\d+$/.test(wikidata)
      ? fetchJson<{ claims?: Claims }>(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${wikidata}&format=json`, UA, 3000, WEEK)
      : null,
  ]);
  if (omdb?.Response !== 'True') return { ratings: [], reviews };

  /** A page id as Wikidata keeps it ("m/anora"), or nothing when it looks odd. */
  const page = (property: string, base: string) => {
    const id = entity?.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
    return typeof id === 'string' && /^[\w\-/!.]+$/.test(id) ? `${base}/${id}` : undefined;
  };

  const ratings: Rating[] = [];
  for (const r of omdb.Ratings ?? []) {
    if (r.Source === 'Internet Movie Database') {
      const votes = Number(omdb.imdbVotes?.replace(/,/g, ''));
      ratings.push({ source: 'IMDb', value: r.Value.replace('/10', ''), votes: votes > 0 ? votes : undefined, url: `https://www.imdb.com/title/${imdb}/` });
    } else if (r.Source === 'Rotten Tomatoes') {
      ratings.push({ source: 'Rotten Tomatoes', value: r.Value, url: page('P1258', 'https://www.rottentomatoes.com') });
    } else if (r.Source === 'Metacritic') {
      ratings.push({ source: 'Metacritic', value: r.Value.replace('/100', ''), url: page('P1712', 'https://www.metacritic.com') });
    }
  }
  const awards = omdb.Awards && omdb.Awards !== 'N/A' ? omdb.Awards : undefined;
  return { ratings, awards, reviews };
}
