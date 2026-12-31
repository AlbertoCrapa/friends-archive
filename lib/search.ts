// Global search: what the server and the page agree on, and the matching that
// needs neither. What it costs is the point of the design (see useSearch in
// components/features/search): typing only looks at what is already on the page,
// Enter asks each outside source once, and the answer is kept for everybody.

import type { MediaType } from '@/types';
import type { RailWork } from '@/lib/home';

export type SearchKind = 'all' | MediaType | 'person';

/** One question to one provider. `multi` is films, series and people in one call. */
export const SOURCES = ['multi', 'movie', 'tv_series', 'person', 'book', 'video_game', 'makers'] as const;
export type SearchSource = (typeof SOURCES)[number];

export const MIN_QUERY = 2;
export const MAX_PAGE = 5;

/** A search still on its way holds the next one back this long at the most. */
export const GAP_MS = 3000;
/** New searches outside per person. The free services are shared by the whole app: these two numbers are the knob. */
export const PER_HOUR = 15;
export const PER_DAY = 50;
const HOUR = 3_600_000;

/** When the next new search is allowed, given when the past ones were made. 0 = now. */
export function limitedUntil(past: number[], now: number): number {
  const until = (window: number, max: number) => {
    const recent = past.filter((t) => now - t < window).sort((a, b) => a - b);
    return recent.length >= max ? recent[recent.length - max] + window : 0;
  };
  return Math.max(until(HOUR, PER_HOUR), until(24 * HOUR, PER_DAY));
}

export interface FoundWork extends RailWork {
  genres: string[];
  /** Books: who wrote it. */
  by?: string[];
}

export interface FoundPerson {
  /** Their page in the app. Authors and game makers have none. */
  id: number | null;
  name: string;
  photo: string | null;
  role: string;
  works: FoundWork[];
}

export interface Found {
  works: FoundWork[];
  people: FoundPerson[];
  /** There is another page behind this one. */
  more: boolean;
}

/** A title already in one of your groups. */
export interface OwnTitle {
  id: string;
  title: string;
  type: MediaType;
  image: string | null;
  external_id: string | null;
  /** Director, author, studio. */
  by: string;
  groupId: string;
  groupName: string;
}

/** "Amélie:  Le Film" and "amelie le film" are the same question. */
export const tidy = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Every word you typed is in there, in any order. */
export function matches(query: string, text: string): boolean {
  const words = tidy(query).split(' ').filter(Boolean);
  const hay = tidy(text);
  return words.length > 0 && words.every((word) => hay.includes(word));
}

/** Your own titles: those that start with it first, then the rest, then by who made them. */
export function findOwn(query: string, titles: OwnTitle[]): OwnTitle[] {
  const q = tidy(query);
  const rank = (t: OwnTitle) => (tidy(t.title).startsWith(q) ? 0 : matches(q, t.title) ? 1 : 2);
  return titles
    .filter((t) => matches(q, `${t.title} ${t.by}`))
    .map((t) => ({ t, r: rank(t) }))
    .sort((a, b) => a.r - b.r)
    .map(({ t }) => t);
}

/** You typed somebody's whole name, and that is the first answer or no title is called that. */
export function isPerson(query: string, found: Found): boolean {
  const q = tidy(query);
  return found.people.some((p) => tidy(p.name) === q && p.works.length > 0) && !found.works.some((w) => tidy(w.title) === q);
}

/** RAWG always answers something. With real matches, the look-alikes go; without, it was a typo and they stay. */
export function realMatches(query: string, works: FoundWork[]): FoundWork[] {
  const real = works.filter((w) => matches(query, w.title));
  return real.length > 0 ? real : works;
}

/** The sections, the one you most likely meant first. Books last: their source is the slow one. */
export function sectionOrder(query: string, multi: Found | null, games: FoundWork[]): Exclude<SearchKind, 'all'>[] {
  const usual = ['movie', 'tv_series', 'person', 'video_game'] as const;
  const q = tidy(query);
  const exact = multi?.works.find((w) => tidy(w.title) === q)?.type;
  const lead =
    multi && isPerson(query, multi)
      ? 'person'
      : exact ?? (games.some((g) => tidy(g.title) === q) ? 'video_game' : multi?.works[0]?.type ?? 'person');
  return [...(usual as readonly Exclude<SearchKind, 'all'>[])].sort((a, b) => Number(b === lead) - Number(a === lead)).concat('book');
}

/** The same person from two sources is one card. */
export function mergePeople(people: FoundPerson[]): FoundPerson[] {
  const byName = new Map<string, FoundPerson>();
  for (const p of people) {
    // Two actors can share a name; an author and an actor of that name are taken as one.
    const key = p.id !== null && byName.get(tidy(p.name))?.id != null ? `${tidy(p.name)}#${p.id}` : tidy(p.name);
    const had = byName.get(key);
    if (!had) byName.set(key, p);
    else {
      const seen = new Set(had.works.map((w) => w.external_id));
      const extra = p.works.filter((w) => !seen.has(w.external_id));
      // TMDB files game makers it knows from documentaries under "Acting".
      const maker = had.role === 'Acting' && p.role.startsWith('Game ') && extra.length > 0;
      byName.set(key, { ...had, id: had.id ?? p.id, photo: had.photo ?? p.photo, role: maker ? p.role : had.role, works: maker ? [...extra, ...had.works] : [...had.works, ...extra] });
    }
  }
  return [...byName.values()];
}

/** Authors who are what you typed, read off the books already found: no extra call. */
export function authorsIn(query: string, books: FoundWork[]): FoundPerson[] {
  const names = [...new Set(books.flatMap((b) => b.by ?? []))].filter((name) => matches(query, name));
  return names.map((name) => ({ id: null, name, photo: null, role: 'Author', works: books.filter((b) => b.by?.includes(name)).slice(0, 4) }));
}
