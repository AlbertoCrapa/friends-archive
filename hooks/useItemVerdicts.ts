'use client';

// ============================================================================
// useItemVerdicts — where the GROUP stands on one item, read fresh when you
// open it.
//
// The archive list already carries everyone's completions, so the sheet can
// draw the room the instant it opens. What the list does NOT carry is (a) the
// other members' in-progress statuses — it only loads the viewer's own and
// everybody's opt-outs, because a list of sixty rows has no space for six
// statuses each — and (b) the notes and ratings people leave, which are the
// whole point of opening an item in a shared archive.
//
// So the sheet pays two small queries, for ONE item, when it opens: who is
// where, and who said what. Nothing is polled and nothing is prefetched. Until
// they answer it shows what the list brought (who finished it and their notes,
// your stars), or, opened before, what it last looked like.
//
// THE RATING IS NOT PART OF THE COMPLETION. It lives on the member's status row
// (docs/migrations/2026-12-26_personal_rating.sql), which survives every change
// of status, so going back to Planned keeps it. Until that migration is run the
// column is not there: the first read fails, the hook remembers that for the
// session, re-asks without it, and nobody is offered stars.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { writeOrQueue, writeRating } from '@/lib/offline';
import type { ItemStatus, MediaItemWithDetails } from '@/types';

export interface Verdict {
  userId: string;
  nickname: string | null;
  consumedAt: string;
  note: string | null;
}

/**
 * Tri-state, module-scoped so the probe happens once per session rather than
 * once per sheet: null = not asked yet, true = the column is there, false = it
 * is not and we must not ask for it again.
 */
let ratingColumn: boolean | null = null;

type ProfileJoin = { nickname: string } | { nickname: string }[] | null;

interface Row {
  user_id: string;
  consumed_at: string;
  note: string | null;
  profiles: ProfileJoin;
}

interface StatusRow {
  user_id: string;
  status: ItemStatus;
  rating?: number | null;
}

function nicknameOf(profiles: ProfileJoin): string | null {
  const profile = Array.isArray(profiles) ? profiles[0] : profiles;
  return profile?.nickname ?? null;
}

/**
 * Two copies of this hook can be up at once: the finished popup opens over the
 * item sheet. Stars pressed in one are the same row in the other, so every copy
 * hears about them, including the one they were pressed in. The archive listens
 * too, for the star on the row.
 */
export const RATED = 'item-rated';
export interface Rated {
  itemId: string;
  userId: string;
  rating: number | null;
}

interface Room {
  verdicts: Verdict[];
  statuses: Record<string, ItemStatus>;
  /** user_id -> 1–5. Members who have not rated are simply not in it. */
  ratings: Record<string, number>;
}

/** What each item's sheet last looked like. This session only, and always re-read. */
const lastSeen = new Map<string, Room>();

export interface Known {
  userId: string;
  verdicts: Verdict[];
  rating: number | null;
}

/** What an archive row already says about where the group stands. */
export const knownOf = (item: MediaItemWithDetails, userId: string): Known => ({
  userId,
  rating: item.rating ?? null,
  verdicts: (item.consumption_records ?? []).map((record) => ({
    userId: record.user_id,
    nickname: record.profile?.nickname ?? null,
    consumedAt: record.consumed_at,
    note: record.note,
  })),
});

/** The room before the database answers. Your own stars are the row's: it hears of every change. */
export function firstLook(before: Room | undefined, known: Known | undefined): Room {
  const ratings = { ...before?.ratings };
  if (known) {
    if (known.rating) ratings[known.userId] = known.rating;
    else delete ratings[known.userId];
  }
  return { verdicts: before?.verdicts ?? known?.verdicts ?? [], statuses: before?.statuses ?? {}, ratings };
}

export function useItemVerdicts({
  itemId,
  enabled,
  known,
}: {
  itemId: string | null;
  enabled: boolean;
  known?: Known;
}) {
  const [first] = useState(() => firstLook(itemId ? lastSeen.get(itemId) : undefined, known));
  const [verdicts, setVerdicts] = useState(first.verdicts);
  const [statuses, setStatuses] = useState(first.statuses);
  const [ratings, setRatings] = useState(first.ratings);
  const latestKnown = useRef(known);
  useEffect(() => {
    latestKnown.current = known;
  });
  /** Counts the viewer's own ratings, so an older answer never replaces a newer press. */
  const edits = useRef(0);
  /** Rating writes run one after another: the last star pressed is the one that stays. */
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(() => !!itemId && lastSeen.has(itemId));
  // Stars from the row prove the column is there: no need to wait for the probe.
  const [ratingsEnabled, setRatingsEnabled] = useState(ratingColumn === true || !!known?.rating);

  const load = useCallback(async () => {
    if (!itemId) return;
    const supabase = createClient();
    setLoading(true);

    const readStatuses = async () => {
      const wanted = ratingColumn === false ? 'user_id, status' : 'user_id, status, rating';
      const read = (columns: string) =>
        supabase.from('item_statuses').select(columns).eq('media_item_id', itemId);
      const first = await read(wanted);
      if (!first.error) {
        ratingColumn ??= true;
        return first.data as unknown as StatusRow[];
      }
      // 42703: there is no rating column. Anything else (a dropped connection) is
      // about this one read, and must not take the stars away for the session.
      if (first.error.code !== '42703') return null;
      ratingColumn = false;
      return ((await read('user_id, status')).data ?? []) as unknown as StatusRow[];
    };

    const editsBefore = edits.current;
    const [records, statusRows] = await Promise.all([
      supabase
        .from('consumption_records')
        .select('user_id, consumed_at, note, profiles(nickname)')
        .eq('media_item_id', itemId),
      readStatuses(),
    ]);
    // No answer: what is on screen already is better than an empty room.
    if (records.data && statusRows) {
      const room: Room = {
        verdicts: (records.data as unknown as Row[]).map((row) => ({
          userId: row.user_id,
          nickname: nicknameOf(row.profiles),
          consumedAt: row.consumed_at,
          note: row.note,
        })),
        statuses: Object.fromEntries(statusRows.map((row) => [row.user_id, row.status])),
        ratings: Object.fromEntries(statusRows.flatMap((row) => (row.rating ? [[row.user_id, row.rating]] : []))),
      };
      lastSeen.set(itemId, room);
      setVerdicts(room.verdicts);
      setStatuses(room.statuses);
      if (edits.current === editsBefore) setRatings(room.ratings);
    }
    setRatingsEnabled((on) => ratingColumn ?? on);
    setLoading(false);
    setLoaded(true);
  }, [itemId]);

  useEffect(() => {
    if (!enabled || !itemId) return;
    const before = lastSeen.get(itemId);
    const room = firstLook(before, latestKnown.current);
    setVerdicts(room.verdicts);
    setStatuses(room.statuses);
    setRatings(room.ratings);
    setLoaded(!!before);
    void load();
  }, [enabled, itemId, load]);

  useEffect(() => {
    const onRated = (event: Event) => {
      const rated = (event as CustomEvent<Rated>).detail;
      if (rated.itemId !== itemId) return;
      setRatings(({ [rated.userId]: _old, ...rest }) =>
        rated.rating ? { ...rest, [rated.userId]: rated.rating } : rest,
      );
    };
    window.addEventListener(RATED, onRated);
    return () => window.removeEventListener(RATED, onRated);
  }, [itemId]);

  /** The viewer's own stars, or null to take them back. Shown at once, put back if refused. */
  const saveRating = useCallback(
    (userId: string, rating: number | null): Promise<{ error: string | null }> => {
      if (!itemId) return Promise.resolve({ error: null });
      const show = (next: number | null) =>
        window.dispatchEvent(new CustomEvent<Rated>(RATED, { detail: { itemId, userId, rating: next } }));
      const previous = ratings[userId] ?? null;
      const edit = ++edits.current;
      show(rating);
      const write = writes.current.then(async () => {
        const result = await writeOrQueue({ kind: 'rating', userId, itemId, rating }, () =>
          writeRating(createClient(), userId, itemId, rating),
        );
        if (!result?.error) return { error: null };
        if (edits.current === edit) show(previous);
        return { error: result.error.message };
      });
      writes.current = write;
      return write;
    },
    [itemId, ratings],
  );

  /**
   * Write the viewer's own note.
   *
   * It is an upsert on (media_item_id, user_id), which is the row that already
   * means "I finished this", so a verdict can never exist without the
   * completion it belongs to. Applied optimistically: a note you have just
   * typed must not blink out and back.
   */
  const saveNote = useCallback(
    async (userId: string, nickname: string | null, note: string | null) => {
      if (!itemId) return { error: null as string | null };

      const previous = verdicts;
      setVerdicts((current) => {
        const index = current.findIndex((entry) => entry.userId === userId);
        if (index === -1) {
          return [
            ...current,
            {
              userId,
              nickname,
              consumedAt: new Date().toISOString(),
              note,
            },
          ];
        }
        const next = [...current];
        next[index] = { ...next[index], note };
        return next;
      });

      // Offline it waits on the device: a verdict is the member's own.
      // ponytail: a reload while still offline shows the saved copy without it
      // until it syncs; overlay the outbox here if that ever matters.
      const result = await writeOrQueue({ kind: 'verdict', userId, itemId, patch: { note } }, () =>
        createClient()
          .from('consumption_records')
          .upsert(
            { media_item_id: itemId, user_id: userId, note },
            { onConflict: 'media_item_id,user_id' },
          ),
      );

      if (result?.error) {
        setVerdicts(previous);
        return { error: result.error.message };
      }
      return { error: null };
    },
    [itemId, verdicts],
  );

  return { verdicts, statuses, ratings, loading, loaded, ratingsEnabled, refresh: load, saveNote, saveRating };
}
