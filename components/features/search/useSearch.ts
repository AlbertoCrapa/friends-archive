'use client';

import { useCallback, useEffect, useReducer, useSyncExternalStore } from 'react';
import { GAP_MS, isPerson, limitedUntil, tidy, type Found, type SearchKind, type SearchSource } from '@/lib/search';

export type Answer = 'loading' | 'failed' | Found;

/** Kept while the app is open: Back, another tab or the same words again ask nobody. */
const answers = new Map<string, Answer>();
const listeners = new Set<() => void>();
const keyOf = (source: SearchSource, query: string, page: number) => `${source}|${page}|${query}`;

const about = (query: string) => [...answers].filter(([key]) => key.endsWith(`|${query}`));
const running = () => [...answers.values()].includes('loading');
let lastAt = 0;

/** Milliseconds before these words may go outside: one search at a time. Words already asked never wait. */
export function searchWait(words: string): number {
  return running() && about(tidy(words)).length === 0 ? Math.max(0, GAP_MS - (Date.now() - lastAt)) : 0;
}

// What this person asked outside in the last day, on this device. The same
// words count once: the second time the answer is already here.
interface Asked { q: string; at: number }
const DAY = 86_400_000;
const askedKey = (userId: string) => `fa:asked:${userId}`;
function readAsked(userId: string): Asked[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(askedKey(userId)) ?? '[]');
    return Array.isArray(list) ? list.filter((a): a is Asked => typeof a?.q === 'string' && typeof a?.at === 'number' && Date.now() - a.at < DAY) : [];
  } catch {
    return [];
  }
}
/** When these words may be searched outside. 0 = now. */
export function searchLimit(userId: string, words: string): number {
  const past = readAsked(userId);
  return past.some((a) => a.q === tidy(words)) ? 0 : limitedUntil(past.map((a) => a.at), Date.now());
}
function noteSearch(userId: string, query: string) {
  lastAt = Date.now();
  const past = readAsked(userId);
  if (past.some((a) => a.q === query)) return;
  try {
    localStorage.setItem(askedKey(userId), JSON.stringify([...past, { q: query, at: lastAt }]));
  } catch {
    // no storage: the server's own ceiling is still there
  }
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
export const useSearching = (words: string) =>
  useSyncExternalStore(subscribe, () => words !== '' && about(tidy(words)).some(([, answer]) => answer === 'loading'), () => false);

async function ask(source: SearchSource, query: string, page: number) {
  const key = keyOf(source, query, page);
  const had = answers.get(key);
  if (had && had !== 'failed') return;
  const put = (answer: Answer) => {
    answers.set(key, answer);
    listeners.forEach((tell) => tell());
  };
  if (answers.size > 200) for (const old of [...answers.keys()].slice(0, 100)) answers.delete(old);
  put('loading');
  try {
    const res = await fetch(`/api/search?source=${source}&page=${page}&q=${encodeURIComponent(query)}`);
    put(res.ok ? ((await res.json()) as Found) : 'failed');
  } catch {
    put('failed');
  }
}

/**
 * Asks only what this tab shows. "All" is three calls at the most: TMDB first,
 * and when the words are somebody's name RAWG is asked for game makers instead
 * of games (it would answer a name with junk).
 */
export function useSearch(asked: string, kind: SearchKind, online: boolean, userId: string) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const query = tidy(asked);
  const get = useCallback((source: SearchSource, page = 1) => answers.get(keyOf(source, query, page)), [query]);

  useEffect(() => subscribe(redraw), []);

  const multi = get('multi');
  const settled = multi !== undefined && multi !== 'loading';
  const person = settled && multi !== 'failed' && isPerson(query, multi);
  const wanted: SearchSource[] = !query
    ? []
    : kind === 'all'
      ? ['multi', 'book', ...(settled ? [person ? 'makers' : 'video_game'] as const : [])]
      : kind === 'person'
        ? ['multi', 'makers']
        : kind === 'book' || kind === 'video_game'
          ? [kind]
          : ['multi'];
  const list = wanted.join();

  useEffect(() => {
    if (!online || !query) return;
    if (about(query).length === 0) {
      // A link can bring words here too, so the count is kept at this one door.
      if (searchLimit(userId, query)) return;
      noteSearch(userId, query);
    }
    // A failed one waits for "Try again".
    for (const source of list.split(',') as SearchSource[]) if (!answers.has(keyOf(source, query, 1))) void ask(source, query, 1);
  }, [list, query, online, userId]);

  return { get, person, wanted, ask: (source: SearchSource, page = 1) => void ask(source, query, page) };
}
