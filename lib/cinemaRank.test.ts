// Run: npx tsx lib/cinemaRank.test.ts
import assert from 'node:assert';
import type { Cinema } from './cinemas';
import { mainCinemas, withFavourites } from './cinemaRank';

const c = (name: string, distance: number, extra: Partial<Cinema> = {}): Cinema => ({
  id: name, name, lat: 0, lon: 0, address: null, website: null, phone: null, screens: null,
  wikidata: null, image: null, webticId: null, distance, ...extra,
});
const names = (l: Cinema[]) => mainCinemas(l).map((x) => x.name);

const parish = c('Cinema Oratorio San Luigi', 300, { website: 'https://x.it' });
const unknown = c('Cinema Aurora', 500);
const multiplex = c('UCI Cinemas Bicocca', 4000, { screens: 18, website: 'https://uci.it' });
const small = c('Cinema Mexico', 2000, { website: 'https://y.it' });

assert.deepEqual(names([parish, unknown, small, multiplex]), ['UCI Cinemas Bicocca', 'Cinema Mexico']);
// A parish hall that is selling film tickets now is open: it stays.
assert.deepEqual(names([{ ...parish, webticId: 1 }]), ['Cinema Oratorio San Luigi']);
// Nothing important around: better the minor ones than an empty page.
assert.deepEqual(names([parish, unknown]).length, 2);
assert.deepEqual(names([c('Pathé Wepler', 100)]), ['Pathé Wepler']);
// A favourite leads, even a minor one, and never appears twice.
const withFav = (l: Cinema[], fav: string) => mainCinemas(l, new Set([fav])).map((x) => x.name);
assert.deepEqual(withFav([parish, unknown, small, multiplex], parish.id), ['Cinema Oratorio San Luigi', 'UCI Cinemas Bicocca', 'Cinema Mexico']);
assert.deepEqual(withFav([small, multiplex], small.id), ['Cinema Mexico', 'UCI Cinemas Bicocca']);
// Saved from another area, 17 m away: one cinema, under the id it was saved with.
const lissone = c('UCI Cinemas Lissone', 0, { id: '45.63391_9.22403', lat: 45.63391, lon: 9.22403 });
const saved = c('UCI Cinemas Lissone', 0, { id: '45.63383_9.22384', lat: 45.63383, lon: 9.22384 });
assert.deepEqual(withFavourites([lissone], [saved]).map((x) => x.id), [saved.id]);
console.log('cinemaRank ok');
