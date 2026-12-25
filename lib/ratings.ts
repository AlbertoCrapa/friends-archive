// Critics' and audiences' scores for one TMDB title, stitched from:
//   TMDB  → the IMDb id (external_ids)
//   OMDb  → IMDb rating, Rotten Tomatoes, Metacritic (free key: 1,000 calls/day)
// Both calls are cached a week on the server and shared by every user, and the
// sheet keeps its own copy on the device, so the daily cap is far away.

import { fetchJson } from '@/lib/providers/http';
import { buildTmdbUrl } from '@/lib/providers/tmdb';

const WEEK = 7 * 24 * 3600;

export interface Rating {
  source: 'IMDb' | 'Rotten Tomatoes' | 'Metacritic';
  value: string;
  url?: string;
}

export async function ratingsFor(externalId: string): Promise<Rating[]> {
  const m = /^tmdb:(movie|tv):(\d+)$/.exec(externalId);
  const key = process.env.OMDB_API_KEY;
  if (!m || !key || !process.env.TMDB_API_KEY) return [];

  const { url, headers } = buildTmdbUrl(`${m[1]}/${m[2]}/external_ids`);
  const ids = await fetchJson<{ imdb_id?: string | null }>(url, headers, 4000, WEEK);
  const imdb = ids?.imdb_id;
  if (!imdb || !/^tt\d+$/.test(imdb)) return [];

  const omdb = await fetchJson<{ Response?: string; Ratings?: { Source: string; Value: string }[] }>(
    `https://www.omdbapi.com/?i=${imdb}&apikey=${key}`,
    undefined, 5000, WEEK
  );
  if (omdb?.Response !== 'True') return [];

  const out: Rating[] = [];
  for (const r of omdb.Ratings ?? []) {
    if (r.Source === 'Internet Movie Database') out.push({ source: 'IMDb', value: r.Value.replace('/10', ''), url: `https://www.imdb.com/title/${imdb}/` });
    else if (r.Source === 'Rotten Tomatoes') out.push({ source: 'Rotten Tomatoes', value: r.Value });
    else if (r.Source === 'Metacritic') out.push({ source: 'Metacritic', value: r.Value.replace('/100', '') });
  }
  return out;
}
