// Run: npx tsx lib/cinemas.test.ts
import assert from 'node:assert';
import { firstAnswer, nearestSame, photoFor, programmeFacts, sameName, type Film, type WikiPhoto } from './cinemas';

// Two chains on the same square stay two cinemas; one cinema written two ways stays one.
assert.equal(sameName('UGC Odéon', 'MK2 Odéon'), false);
assert.equal(sameName('Gaumont Parnasse', 'Pathé Parnasse'), true);
assert.equal(sameName('CINEMA TEATRO DANTE - Castellanza', 'Cine-Teatro Dante'), true);

const at = { lat: 38.12, lon: 13.358 };
const photo = (title: string, label: string, lat = at.lat): WikiPhoto => ({
  title, pageimage: `${title}.jpg`, coordinates: [{ lat, lon: at.lon }], entityterms: { label: [label] },
});
const cinema = (name: string, wikidata: string | null = null) => ({ name, ...at, wikidata });

// Next door is not enough: this really happened in Palermo.
assert.equal(photoFor(cinema('Cinema Rouge Et Noir'), [photo('Q1', 'Teatro al Massimo')]), null);
// Sharing only part of the name is not enough either.
assert.equal(photoFor(cinema('Cineteca Milano Meet'), [photo('Q1', 'Cineteca Italiana')]), null);
assert.match(photoFor(cinema('Cinema Plinius Multisala'), [photo('Q1', 'Teatro X'), photo('Q2', 'Cinema Plinius')])!.image, /Q2\.jpg/);
// Same name, other side of town.
assert.equal(photoFor(cinema('Cinema Lux'), [photo('Q1', 'Cinema Lux', 38.2)]), null);
// OSM's own link wins whatever the name.
assert.match(photoFor(cinema('The Space Cinema', 'Q9'), [photo('Q1', 'The Space Cinema'), photo('Q9', 'Odeon Multisala')])!.image, /Q9\.jpg/);

// Real positions: "Nouvel Odéon" is 170 m from "MK2 Odéon" and must join its own twin.
const spot = (name: string, lat: number, lon: number) => ({
  name, lat, lon, address: null, website: null, phone: null, screens: null, wikidata: null, image: null, webticId: null,
});
assert.equal(
  nearestSame([spot('MK2 Odéon', 48.85222, 2.34281), spot('Nouvel Odéon', 48.85075, 2.34178)], spot('Nouvel Odéon', 48.85081, 2.34178)),
  1
);

// The facts count only what is still to come, and next is the soonest of any film.
const film = (title: string, tags: string[], ...shows: [string, string][]): Film => ({
  eventId: title.length, title, originalTitle: null, year: null, duration: null, poster: null, tags,
  shows: shows.map(([start, screen], i) => ({ performanceId: i, start, screen, buyUrl: '' })),
});
const facts = programmeFacts(
  [film('Late', ['2D', 'ATMOS'], ['2026-12-26T21:00:00', 'Sala 1'], ['2026-12-26T14:00:00', 'Sala 9']), film('Soon', ['O.V.'], ['2026-12-26T18:30:00', 'Sala 2'])],
  '2026-12-26T16:00:00'
);
assert.equal(facts.next?.title, 'Soon');
assert.deepEqual([facts.shows, facts.screens, facts.formats], [2, 2, ['Dolby Atmos', 'Original language']]);
assert.equal(programmeFacts([], '2026-12-26T16:00:00').next, null);

// A sleeping server does not hold the line, a failed one is skipped at once, and the winner stops the queue.
const after = <T,>(ms: number, value: T) => () => new Promise<T>((r) => setTimeout(r, ms, value));
(async () => {
  let asked = 0;
  const count = <T,>(t: () => Promise<T>) => () => (asked++, t());
  const start = Date.now();
  assert.equal(await firstAnswer([after(2000, 'asleep'), async () => null, async () => { throw new Error(); }, after(20, 'awake'), count(after(0, 'never'))], 50), 'awake');
  assert.ok(Date.now() - start < 500);
  await after(100, null)();
  assert.equal(asked, 0);
  assert.equal(await firstAnswer<string>([after(80, null), after(0, null)], 10), null);
  console.log('cinemas ok');
})();
