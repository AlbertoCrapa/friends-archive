// "What do we watch tonight?" — picks from what the group already keeps.
// Films and series only. No AI, no table of its own: order and exclusion.

import type { ItemStory, MediaItemWithDetails } from '@/types';
import { parseTags } from '@/lib/utils';

export interface TonightItem {
  id: string;
  title: string;
  type: 'movie' | 'tv_series';
  external_id: string | null;
  image_url: string | null;
  added_by: string;
  created_at: string;
  /** A film's runtime, when the archive has it. */
  minutes: number | null;
  /** Labels from GENRES. Null when the title carries no tag at all. */
  genres: string[] | null;
  /** Members this is no use to: finished it, or not interested. */
  out: string[];
}

export const SHOWN = 5;
/** How many titles a filter may look up at once: the story endpoint allows 40 a minute. */
export const CHECKED = 20;
export const SHORT = 120;

/** Subscriptions in Italy. Names as TMDB writes them, which changes: match the start. */
export const SERVICES: { label: string; match: RegExp }[] = [
  { label: 'Netflix', match: /^netflix/i },
  { label: 'Prime Video', match: /^amazon prime/i },
  { label: 'Disney+', match: /^disney/i },
  { label: 'Apple TV+', match: /^apple tv/i },
  { label: 'NOW', match: /^now\b/i },
  { label: 'Paramount+', match: /^paramount/i },
];

/**
 * Genres to pick from. TMDB files films and series under different names ("Thriller"
 * is only for films, a series is "Crime" or "Mystery"), so each one gathers its cousins.
 */
export const GENRES: { label: string; match: RegExp }[] = [
  { label: 'Comedy', match: /comedy/i },
  { label: 'Thriller & crime', match: /thriller|crime|mystery/i },
  { label: 'Action', match: /action|adventure|western/i },
  { label: 'Sci-fi & fantasy', match: /sci-?fi|science fiction|fantasy/i },
  { label: 'Horror', match: /horror/i },
  { label: 'Romance', match: /roman(ce|tic)/i },
  { label: 'Drama', match: /drama/i },
  { label: 'Animation', match: /animat|anime/i },
  { label: 'Documentary', match: /documentar/i },
  { label: 'Family', match: /family|kids/i },
  { label: 'History & war', match: /histor|\bwar\b/i },
];

export function genresOf(tags: string | null | undefined): string[] | null {
  const own = parseTags(tags);
  return own.length ? GENRES.filter((g) => own.some((t) => g.match.test(t))).map((g) => g.label) : null;
}

/**
 * What people feel like. Two genres narrow, as tags do in the archive: Comedy
 * and Romance is a romantic comedy. `untagged` were passed over for having no genre.
 */
export function inMood(items: TonightItem[], kind: string, genres: string[]): { fits: TonightItem[]; untagged: number } {
  const ofKind = items.filter((i) => !kind || i.type === kind);
  return {
    fits: ofKind.filter((i) => genres.every((g) => i.genres?.includes(g))),
    untagged: genres.length ? ofKind.filter((i) => !i.genres).length : 0,
  };
}

/** Services that include the title. "… Amazon Channel" is a separate subscription, so it is not one. */
export function streamsOn(story: ItemStory | null | undefined): string[] {
  const names = (story?.where ?? []).filter((w) => w.kind === 'stream' && !/channel/i.test(w.name)).map((w) => w.name);
  return SERVICES.filter((s) => names.some((n) => s.match.test(n))).map((s) => s.label);
}

/**
 * Everything the people here could all start, oldest first, dealt one adder at a
 * time so a single prolific friend cannot fill the table.
 */
export function pool(items: TonightItem[], here: string[]): TonightItem[] {
  const byAdder = new Map<string, TonightItem[]>();
  for (const item of [...items].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (item.out.some((id) => here.includes(id))) continue;
    byAdder.set(item.added_by, [...(byAdder.get(item.added_by) ?? []), item]);
  }
  const hands = [...byAdder.values()];
  const dealt: TonightItem[] = [];
  for (let i = 0; hands.some((h) => i < h.length); i++) for (const hand of hands) if (hand[i]) dealt.push(hand[i]);
  return dealt;
}

/** Start the pool further along, wrapping round. */
export function rotate<T>(list: T[], by: number): T[] {
  const at = list.length ? by % list.length : 0;
  return [...list.slice(at), ...list.slice(0, at)];
}

/**
 * The titles to show, and how many were passed over because nobody could say
 * how long they run or where they stream. A series always fits the evening: you
 * watch one episode.
 */
export function pick(
  candidates: TonightItem[],
  stories: ReadonlyMap<string, ItemStory | null>,
  want: { short: boolean; services: string[] }
): { picks: TonightItem[]; unknown: number } {
  const picks: TonightItem[] = [];
  let unknown = 0;
  for (const item of candidates) {
    if (picks.length === SHOWN) break;
    const story = item.external_id ? stories.get(item.external_id) : null;
    if (want.short && item.type === 'movie') {
      const minutes = item.minutes ?? story?.minutes;
      if (!minutes) { unknown++; continue; }
      if (minutes > SHORT) continue;
    }
    // Any one of the services you have is enough.
    if (want.services.length) {
      if (!story?.where) { unknown++; continue; }
      if (!streamsOn(story).some((s) => want.services.includes(s))) continue;
    }
    picks.push(item);
  }
  return { picks, unknown };
}

/** The group page already holds everything; reshape it. */
export function fromArchive(items: MediaItemWithDetails[], notInterested: Record<string, string[]>, viewer: string): TonightItem[] {
  return items.flatMap((item) => {
    if (item.type !== 'movie' && item.type !== 'tv_series') return [];
    // The viewer's own status is the live one; the others' are as the page loaded.
    const others = [...(item.consumption_records ?? []).map((r) => r.user_id), ...(notInterested[item.id] ?? [])].filter((id) => id !== viewer);
    const mine = item.status === 'completed' || item.status === 'not_interested';
    return [{
      id: item.id,
      title: item.title,
      type: item.type,
      external_id: item.external_id ?? null,
      image_url: item.image_url ?? null,
      added_by: item.added_by,
      created_at: item.created_at,
      minutes: (item.metadata as { duration_minutes?: number } | null)?.duration_minutes ?? null,
      genres: genresOf(item.genre),
      out: mine ? [...others, viewer] : others,
    }];
  });
}
