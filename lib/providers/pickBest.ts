// The search result a recognized title most likely means. Pure — see
// pickBest.test.ts.

import type { ExternalWork } from '@/types';

/** A title without case, accents or punctuation, to compare two of them. */
export const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Exact title + year, then exact title, then year, then the provider's own
 * top hit (they already rank by relevance/popularity). A year off by one still
 * counts — festival vs. theatrical release dates disagree all the time.
 */
export function pickBest(
  results: ExternalWork[],
  title: string,
  year?: number
): ExternalWork | null {
  if (results.length === 0) return null;
  const want = norm(title);
  const sameTitle = (w: ExternalWork) => norm(w.title) === want;
  const sameYear = (w: ExternalWork) => !!year && !!w.year && Math.abs(w.year - year) <= 1;
  return (
    results.find((w) => sameTitle(w) && sameYear(w)) ??
    results.find(sameTitle) ??
    results.find(sameYear) ??
    results[0]
  );
}

/**
 * Do the words copied from the post really name this title? "Dune" names
 * "Dune: Part Two"; "a trick" does not. Short names must match in full, or
 * "If" would be found inside half the sentences in English.
 */
export function sameName(name: string, title: string): boolean {
  const a = norm(name);
  const b = norm(title);
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= 4 && ` ${long} `.includes(` ${short} `);
}

/** The same title, or one with a subtitle the other leaves out. */
export function startsSame(a: string, b: string): boolean {
  const [short, long] = [norm(a), norm(b)].sort((x, y) => x.length - y.length);
  return short === long || (short.length > 0 && long.startsWith(`${short} `));
}
