// What a member's archive says about them. Pure: the profile page reads the
// rows (RLS already limits them to groups the viewer may see), this counts.

import type { MediaType } from '@/types';
import { PERSON_KEYS, getPeople, parseTags } from '@/lib/utils';

export interface StatTitle {
  id: string;
  group_id: string;
  title: string;
  type: MediaType;
  genre: string | null;
  metadata: unknown;
  image_url: string | null;
  external_id: string | null;
}
export interface FinishedRow { consumed_at: string; item: StatTitle }
export interface StatusRow { user_id: string; status: string; rating: number | null; nickname: string | null; item: StatTitle }

/** One film in three groups is still one film. */
const workKey = (t: StatTitle) => t.external_id ?? `${t.type}:${t.title.trim().toLowerCase()}`;

function uniqueWorks<T extends { item: StatTitle }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(workKey(r.item)) && !!seen.add(workKey(r.item)));
}

/** Most frequent first; names are counted case-insensitively and shown as first written. */
function top<T extends { name: string }>(entries: T[], limit: number, min = 1): Array<T & { count: number }> {
  const counts = new Map<string, T & { count: number }>();
  for (const e of entries) {
    const key = e.name.toLowerCase();
    const hit = counts.get(key);
    if (hit) hit.count += 1;
    else counts.set(key, { ...e, count: 1 });
  }
  return [...counts.values()].filter((e) => e.count >= min).sort((a, b) => b.count - a.count).slice(0, limit);
}

/** `finished` and `statuses` newest first. */
export function profileStats(finished: FinishedRow[], statuses: StatusRow[], now = new Date()) {
  const done = uniqueWorks(finished);
  const byType: Record<MediaType, number> = { movie: 0, tv_series: 0, book: 0, video_game: 0 };
  for (const { item } of done) byType[item.type] += 1;

  // The last twelve months, oldest first, this month last.
  const months = Array.from({ length: 12 }, (_, i) => ({
    key: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7),
    count: 0,
  }));
  for (const row of done) {
    const month = months.find((m) => m.key === row.consumed_at.slice(0, 7));
    if (month) month.count += 1;
  }

  const rated = uniqueWorks(statuses.filter((s) => s.rating));
  return {
    total: done.length,
    byType,
    months,
    genres: top(done.flatMap(({ item }) => parseTags(item.genre).map((name) => ({ name }))), 6),
    // Twice is a coincidence worth showing; once is just a film.
    people: top(done.flatMap(({ item }) => PERSON_KEYS.flatMap((k) => getPeople(item.metadata, k))), 5, 2),
    topShelf: rated.filter((s) => s.rating === 5).slice(0, 12).map((s) => s.item),
    inProgress: uniqueWorks(statuses.filter((s) => s.status === 'consuming')).slice(0, 12).map((s) => s.item),
    average: rated.length ? rated.reduce((sum, s) => sum + s.rating!, 0) / rated.length : null,
    ratedCount: rated.length,
  };
}
export type ProfileStats = ReturnType<typeof profileStats>;

export interface TasteTwin { nickname: string; match: number; shared: number }

/** The member whose stars agree most with yours, over at least three titles you both rated. */
export function tasteTwin(userId: string, statuses: StatusRow[]): TasteTwin | null {
  const mine = new Map<string, number>();
  for (const s of statuses) if (s.user_id === userId && s.rating && !mine.has(workKey(s.item))) mine.set(workKey(s.item), s.rating);

  const others = new Map<string, { nickname: string; works: Map<string, number> }>();
  for (const s of statuses) {
    const own = mine.get(workKey(s.item));
    if (s.user_id === userId || !s.rating || !own || !s.nickname) continue;
    const other = others.get(s.user_id) ?? { nickname: s.nickname, works: new Map() };
    other.works.set(workKey(s.item), Math.abs(own - s.rating));
    others.set(s.user_id, other);
  }
  return [...others.values()]
    .filter((o) => o.works.size >= 3)
    .map((o) => {
      const gaps = [...o.works.values()];
      // Four stars apart is the furthest two people can be.
      return { nickname: o.nickname, shared: gaps.length, match: Math.round(100 * (1 - gaps.reduce((a, b) => a + b, 0) / gaps.length / 4)) };
    })
    .sort((a, b) => b.match - a.match || b.shared - a.shared)[0] ?? null;
}
