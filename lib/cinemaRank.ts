// Which cinemas are worth showing first. Pure and client-safe: it runs on the
// list the phone already has cached, so it costs no API call.
//
// Nobody publishes "is this place really open", so it is inferred: selling
// tickets for films right now (WebTic), being a chain or multiplex, number of
// screens, having a website. Parish halls and summer arenas start behind.
// ponytail: name + metadata heuristic; tune the weights if a real cinema hides.

import type { Cinema } from '@/lib/cinemas';

const BIG = /\b(uci|the space|notorious|cinelandia|anteo|arcadia|multisala|multiplex|multicinema|megaplex|cineplex|cineplexx|pathe|gaumont|ugc|mk2|cgr|megarama|odeon|cineworld|vue|picturehouse|yelmo|cinesa|kinepolis|cinepolis|cinestar|cinemaxx)\b/;
const OCCASIONAL = /\b(oratorio|parrocchia|parrocchiale|parish|paroisse|paroissiale?|pfarrsaal|don bosco|sala della comunita|circolo|cineforum|cineclub|auditorium|arena|estiv[ao]|all'aperto|open.air|plein air|drive.?in)\b/;

export function importance(c: Cinema): number {
  const name = c.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'");
  return (
    (c.webticId ? 3 : 0) +
    (BIG.test(name) ? 3 : 0) +
    ((c.screens ?? 0) >= 4 ? 2 : (c.screens ?? 0) >= 2 ? 1 : 0) +
    (c.website ? 1 : 0) +
    (c.wikidata ? 1 : 0) -
    (OCCASIONAL.test(name) ? 2 : 0)
  );
}

// A cinema's id is its position, and the source that gives the position can
// change with the area searched: the same place comes back some metres away.
type Spot = Pick<Cinema, 'lat' | 'lon'>;
export const samePlace = (a: Spot, b: Spot) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111_320 < 60;

/** Give a cinema you saved the id you saved it with, so it is recognised, and can be removed, everywhere. */
export const withSavedIds = (cinemas: Cinema[], favourites: Cinema[]): Cinema[] =>
  cinemas.map((c) => {
    if (favourites.some((f) => f.id === c.id)) return c;
    const saved = favourites.find((f) => samePlace(f, c));
    return saved ? { ...c, id: saved.id } : c;
  });

/** The known cinemas plus the favourites missing from them: yours may be in another city. */
export function withFavourites(cinemas: Cinema[], favourites: Cinema[]): Cinema[] {
  const near = withSavedIds(cinemas, favourites);
  const known = new Set(near.map((c) => c.id));
  return [...near, ...favourites.filter((c) => !known.has(c.id))];
}

/**
 * The cinemas that matter, best mix of close and important first: each point
 * of importance is worth one kilometre. Where only minor ones exist, all of them.
 * Your favourites (by id) always come first, however minor.
 */
export function mainCinemas(cinemas: Cinema[], favourites: ReadonlySet<string> = new Set()): Cinema[] {
  const main = cinemas.filter((c) => importance(c) >= 1);
  const cost = (c: Cinema) => (c.distance ?? 0) / 1000 - importance(c);
  const ranked = (main.length ? main : [...cinemas]).sort((a, b) => cost(a) - cost(b));
  const isMine = (c: Cinema) => favourites.has(c.id);
  return favourites.size ? [...cinemas.filter(isMine), ...ranked.filter((c) => !isMine(c))] : ranked;
}
