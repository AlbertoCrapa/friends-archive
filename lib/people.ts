// ============================================================================
// A person (actor, director, writer…) from TMDB: who they are and what they
// made. One call — details with combined_credits appended — cached for a week
// on the server and shared by every user.
// ============================================================================

import { fetchJson } from '@/lib/providers/http';
import { buildTmdbUrl } from '@/lib/providers/tmdb';
import type { RailWork } from '@/lib/home';

const WEEK = 7 * 24 * 3600;

interface TmdbCredit {
  id: number;
  media_type: 'movie' | 'tv';
  title?: string;
  name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_count?: number;
  popularity?: number;
  character?: string;
  job?: string;
  episode_count?: number;
}

interface TmdbPerson {
  id: number;
  name: string;
  biography?: string;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  profile_path?: string | null;
  known_for_department?: string;
  combined_credits?: { cast?: TmdbCredit[]; crew?: TmdbCredit[] };
}

export interface Credit extends RailWork {
  role: string;
  /** Crew only: "Director", "Screenplay"… */
  job: string | null;
  votes: number;
}

export interface Person {
  id: number;
  name: string;
  photo: string | null;
  bio: string | null;
  department: string | null;
  born: string | null;
  died: string | null;
  birthplace: string | null;
  knownFor: Credit[];
  acting: Credit[];
  /** Directing, writing, producing… grouped by department-ish job. */
  crew: Credit[];
}

function toCredit(c: TmdbCredit, role: string): Credit {
  const date = c.release_date || c.first_air_date || '';
  return {
    external_id: `tmdb:${c.media_type}:${c.id}`,
    type: c.media_type === 'movie' ? 'movie' : 'tv_series',
    title: (c.title ?? c.name ?? '').trim(),
    year: Number(date.slice(0, 4)) || null,
    image: c.poster_path ? `https://image.tmdb.org/t/p/w342${c.poster_path}` : null,
    backdrop: c.backdrop_path ? `https://image.tmdb.org/t/p/w780${c.backdrop_path}` : null,
    role,
    job: c.job ?? null,
    votes: c.vote_count ?? 0,
    when: date || null,
  };
}

/** Newest first; undated (announced) works on top. */
const byYear = (a: Credit, b: Credit) => (b.year ?? 9999) - (a.year ?? 9999);

/** One entry per work: the same film credited twice (actor + producer) keeps the first role. */
function unique(credits: Credit[]): Credit[] {
  const seen = new Set<string>();
  return credits.filter((c) => (seen.has(c.external_id) ? false : (seen.add(c.external_id), true)));
}

export async function getPerson(id: number): Promise<Person | null> {
  if (!process.env.TMDB_API_KEY || !Number.isInteger(id) || id <= 0) return null;
  const { url, headers } = buildTmdbUrl(`person/${id}?append_to_response=combined_credits`);
  const p = await fetchJson<TmdbPerson>(url, headers, 5000, WEEK);
  if (!p?.id) return null;

  // Talk shows and award nights list hundreds of "Self" credits: noise here.
  const isSelf = (c: TmdbCredit) => /^(self|himself|herself|themselves)\b/i.test(c.character ?? '');
  const acting = unique(
    (p.combined_credits?.cast ?? [])
      .filter((c) => !isSelf(c) && (c.title || c.name))
      .map((c) => toCredit(c, c.character?.trim() || 'Actor'))
  ).sort(byYear);
  // Crew keeps one row per work AND job: directing and writing the same film
  // are two credits, shown under two tabs.
  const seenJob = new Set<string>();
  const crew = (p.combined_credits?.crew ?? [])
    .filter((c) => (c.title || c.name) && !seenJob.has(`${c.media_type}${c.id}${c.job}`) && seenJob.add(`${c.media_type}${c.id}${c.job}`))
    .map((c) => toCredit(c, c.job ?? 'Crew'))
    .sort(byYear);

  // "Known for": what most people have seen them in — the most-voted works,
  // with a poster, across both lists.
  const knownFor = unique([...acting, ...crew].filter((c) => c.image))
    .sort((a, b) => b.votes - a.votes)
    .slice(0, 12);

  return {
    id: p.id,
    name: p.name,
    photo: p.profile_path ? `https://image.tmdb.org/t/p/h632${p.profile_path}` : null,
    bio: p.biography?.trim() || null,
    department: p.known_for_department ?? null,
    born: p.birthday ?? null,
    died: p.deathday ?? null,
    birthplace: p.place_of_birth ?? null,
    knownFor,
    acting,
    crew,
  };
}
