// npx tsx lib/search.test.ts
import assert from 'node:assert/strict';
import { authorsIn, findOwn, isPerson, matches, mergePeople, realMatches, sectionOrder, tidy, limitedUntil, type FoundPerson, type FoundWork, type OwnTitle } from './search';

const work = (title: string, type: FoundWork['type'] = 'movie', by?: string[]): FoundWork => ({ external_id: `${type}:${title}`, type, title, year: null, image: null, genres: [], by });
const person = (name: string, id: number | null, works = [work('X')]): FoundPerson => ({ id, name, photo: null, role: 'Acting', works });
const own = (title: string, by = ''): OwnTitle => ({ id: title, title, by, type: 'movie', image: null, external_id: null, groupId: 'g', groupName: 'G' });

assert.equal(tidy("  Amélie: L'Été "), 'amelie lete');
assert.ok(matches('nolan inter', 'Interstellar Christopher Nolan'));
assert.ok(!matches('  ', 'anything'));
assert.deepEqual(findOwn('dune', [own('Children of Dune'), own('Other', 'Dune Smith'), own('Dune')]).map((t) => t.title), ['Dune', 'Children of Dune', 'Other']);

const nolan = { works: [work('The Christopher Nolan Experience')], people: [person('Christopher Nolan', 1)], more: false };
assert.ok(isPerson('christopher nolan', nolan));
assert.ok(!isPerson('nolan', nolan));
assert.equal(sectionOrder('christopher nolan', nolan, [])[0], 'person');
assert.equal(sectionOrder('elden ring', { works: [work('Ringo')], people: [], more: false }, [work('Elden Ring', 'video_game')])[0], 'video_game');
assert.equal(sectionOrder('x', null, []).length, 5);

assert.deepEqual(realMatches('elden ring', [work('eden'), work('Elden Ring')]).map((w) => w.title), ['Elden Ring']);
assert.equal(realMatches('zeldda', [work('Zelda')]).length, 1);

const merged = mergePeople([person('Hideo Kojima', 7), person('Hideo Kojima', null, [work('Death Stranding', 'video_game')]), person('Hideo Kojima', 8)]);
assert.equal(merged.length, 2);
assert.deepEqual(merged[0].works.map((w) => w.title), ['X', 'Death Stranding']);
assert.deepEqual(authorsIn('king', [work('It', 'book', ['Stephen King']), work('Dune', 'book', ['Frank Herbert'])]).map((p) => p.name), ['Stephen King']);
const at = (n: number, every: number) => Array.from({ length: n }, (_, i) => i * every);
assert.equal(limitedUntil(at(14, 1000), 60_000), 0);
assert.equal(limitedUntil(at(15, 1000), 60_000), 3_600_000);
assert.equal(limitedUntil(at(15, 1000), 3_600_001), 0);
assert.equal(limitedUntil(at(50, 1_000_000), 50_000_000), 24 * 3_600_000);
console.log('search ok');
