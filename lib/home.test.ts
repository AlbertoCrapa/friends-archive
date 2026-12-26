// npx tsx lib/home.test.ts
import assert from 'node:assert/strict';
import { recommendFor, tasteOf, type RatedTitle } from './home';

const title = (id: number, ...ratings: number[]): RatedTitle => ({ external_id: `tmdb:movie:${id}`, title: `T${id}`, ratings });
const order = (items: RatedTitle[]) => tasteOf(items).map((t) => t.title).join(' ');

assert.equal(order([title(1), title(2), title(3)]), 'T1 T2 T3', 'nobody rated: newest first, as before');
assert.equal(order([title(1), title(2, 4), title(3, 5), title(4, 5, 5)]), 'T4 T3 T2 T1', 'loved first, by how much and by how many');
assert.equal(order([title(1, 2), title(2, 1, 1), title(3, 5, 1), title(4, 3)]), 'T3 T4', 'disliked never leads; a split room is neutral');
assert.equal(order([{ external_id: 'rawg:game:1', title: 'game', ratings: [5] }, title(1)]), 'T1', 'films and series only');
assert.equal(tasteOf(Array.from({ length: 40 }, (_, i) => title(i))).length, 15);
assert.equal(tasteOf([title(1, 5, 5, 5, 5, 5)])[0].weight, 5, 'one title cannot take the whole rail');

async function main() {
  process.env.TMDB_API_KEY = 'x'.repeat(32);
  const lists: Record<string, number[]> = { '1': [10, 11, 99], '2': [20, 21, 1] };
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (String(url).includes('page=2')) return Response.json({ results: [] });
    const id = /movie\/(\d+)\/recommendations/.exec(String(url))![1];
    return Response.json({ results: lists[id].map((n) => ({ id: n, title: `R${n}`, poster_path: '/p.jpg' })) });
  }) as typeof fetch;
  const works = await recommendFor([title(1), title(2, 5)]);
  assert.deepEqual(works.map((w) => w.title), ['R20', 'R21', 'R10', 'R11', 'R99'], 'the loved title leads, and what the group has is left out');
  assert.equal(works[0].because, 'T2');
  assert.equal(works[2].because, undefined, 'an unrated title is not a reason');

  lists['3'] = Array.from({ length: 20 }, (_, i) => 100 + i);
  assert.equal((await recommendFor([title(3)])).length, 20, 'more than one set, for the refresh button');
  console.log('home ok');
}
void main();
