// Nudges between friends (docs/migrations/2026-12-31_nudges.sql): the shapes,
// and what to show of them on a given day.

import type { MediaType } from '@/types';

export type NudgeKind = 'for' | 'together' | 'swap' | 'forgotten';

/** Backgrounds the sender can choose. The popcorn and the moon keep their own. */
export const TONES = ['plum', 'green', 'gold', 'sea', 'rose'] as const;
export type NudgeTone = (typeof TONES)[number];
export const canTone = (kind: NudgeKind) => kind === 'for' || kind === 'swap';
export const toneOf = (kind: NudgeKind, tone: NudgeTone | null): NudgeTone => tone ?? (kind === 'swap' ? 'green' : 'plum');

export interface NudgeWork {
  id?: string;
  title: string;
  type: MediaType;
  image: string | null;
  since?: string;
  /** Which title it is, outside any group. */
  external_id?: string | null;
  year?: number | null;
}

/** What a nudge is about: a title of a group (it has an id), or any title at all. */
export interface NudgeTarget extends NudgeWork {
  groupId?: string;
}

export interface Nudge {
  id: string;
  kind: NudgeKind;
  status: 'open' | 'accepted';
  /** The other one: who asked you, or who said yes to you. */
  friend: string;
  /** You sent it, they accepted, and there is something for you to do too. */
  sent: boolean;
  work: NudgeWork;
  note: string | null;
  tone: NudgeTone | null;
  /** Together: the evenings offered. None means one of these days. */
  days: string[];
  offers: NudgeWork[];
  due: string | null;
  created_at: string;
  /** Where the title you have to finish is, when you can open it. */
  href: string | null;
}

/** An unanswered one leaves by itself after this long. */
const OPEN_DAYS = 14;

export const dayOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** What still matters today: waiting for an answer first, then what is due soonest. Nobody is told off for being late. */
export function current(nudges: Nudge[], now: Date): Nudge[] {
  const today = dayOf(now);
  return nudges
    // Every evening it named is gone. One that named none is still good.
    .filter((i) => i.status === 'accepted' || !i.days.length || i.days.some((d) => d >= today))
    .map((i) => (i.kind === 'together' && i.status === 'open' ? { ...i, days: i.days.filter((d) => d >= today) } : i))
    .filter((i) => (i.status === 'accepted' ? !i.due || i.due >= today : now.getTime() - Date.parse(i.created_at) < OPEN_DAYS * 86_400_000))
    .sort((a, b) => Number(a.status === 'accepted') - Number(b.status === 'accepted') || (a.due ?? '').localeCompare(b.due ?? '') || b.created_at.localeCompare(a.created_at));
}

/** An evening together that names no evening. */
export const SOMEDAY = 'one of these days';

/** "Today", "Tomorrow", "Friday", then "14 Jan". */
export function dayName(day: string, now: Date): string {
  const date = new Date(`${day}T12:00:00`);
  const away = Math.round((date.getTime() - new Date(`${dayOf(now)}T12:00:00`).getTime()) / 86_400_000);
  if (away === 0) return 'today';
  if (away === 1) return 'tomorrow';
  if (away > 1 && away < 7) return date.toLocaleDateString('en-GB', { weekday: 'long' });
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const VERB: Record<MediaType, [string, string, string]> = {
  movie: ['watch', 'watches', 'watched'],
  tv_series: ['watch', 'watches', 'watched'],
  book: ['read', 'reads', 'read'],
  video_game: ['play', 'plays', 'played'],
};
export const verb = (type: MediaType) => VERB[type]?.[0] ?? 'watch';
export const verbs = (type: MediaType) => VERB[type]?.[1] ?? 'watches';
export const verbed = (type: MediaType) => VERB[type]?.[2] ?? 'watched';
