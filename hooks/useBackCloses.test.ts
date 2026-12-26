// npx tsx hooks/useBackCloses.test.ts
import assert from 'node:assert/strict';

// A browser history small enough to read: entries, a cursor, and steps that land later.
type Entry = { state: unknown; url: string };
const entries: Entry[] = [{ state: { __NA: true }, url: 'https://x.test/home' }];
let at = 0;
let router = 0;
const listeners: Array<(e: unknown) => void> = [];
const location = {
  get href() { return entries[at].url; },
  get pathname() { return new URL(entries[at].url).pathname; },
  get search() { return new URL(entries[at].url).search; },
};
const go = (n: number) => setTimeout(() => {
  if (!entries[at + n]) throw new Error('left the app');
  at += n;
  let stopped = false;
  const event = { state: entries[at].state, stopImmediatePropagation: () => { stopped = true; } };
  for (const l of listeners) l(event);
  if (!stopped) router += 1; // Next's own listener, after ours
}, 2);
const push = (state: unknown, _: string, url: string) => { entries.splice(at + 1); entries.push({ state, url }); at += 1; };
Object.assign(globalThis, {
  window: {
    location,
    history: {
      get state() { return entries[at].state; },
      go,
      pushState: push,
      replaceState: (state: unknown, _: string, url = entries[at].url) => { entries[at] = { state, url }; },
    },
    addEventListener: (_: string, l: (e: unknown) => void) => listeners.push(l),
  },
});
const rest = () => new Promise((r) => setTimeout(r, 25));

async function main() {
  const { addLayer } = await import('./useBackCloses');
  const closed: string[] = [];
  const open = (name: string, item?: string) => {
    const off = addLayer({ item, close: () => { closed.push(name); off(); } });
    return off;
  };

  open('film'); await rest();
  open('comment'); await rest();
  assert.equal(at, 2, 'one entry each');
  go(-1); await rest();
  assert.deepEqual(closed, ['comment'], 'back closes the top one only');
  assert.equal(at, 1);
  go(-1); await rest();
  assert.deepEqual(closed, ['comment', 'film']);
  assert.equal(at, 0);
  assert.equal(router, 0, 'the router never hears of it');

  const byHand = open('film'); await rest();
  byHand(); await rest();
  assert.equal(at, 0, 'closed by hand, nothing is left behind');

  const tonight = open('tonight'); await rest();
  tonight(); const sheet = open('sheet', '7'); await rest();
  assert.equal(at, 1, 'one swapped for another keeps the entry');
  assert.equal(location.search, '?item=7');
  // A router refresh wipes our mark and the address; a dialog on top still counts right.
  entries[at] = { state: { __NA: true }, url: 'https://x.test/home' };
  open('rating'); await rest();
  go(-1); await rest();
  assert.equal(closed.at(-1), 'rating');
  sheet(); await rest();
  assert.equal(at, 0);
  assert.equal(location.search, '');

  // A link followed from inside a dialog: its entry must not eat a back press.
  const leaving = open('film'); await rest();
  push({ __NA: true }, '', 'https://x.test/cinema');
  leaving(); await rest();
  assert.equal(location.pathname, '/cinema', 'stays on the page just opened');
  go(-1); await rest();
  assert.equal(at, 0, 'back steps over it');
  assert.equal(router, 1, 'and the router restored the page');
  console.log('back closes ok');
}
void main();
