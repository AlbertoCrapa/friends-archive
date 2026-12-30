// ============================================================================
// Cinemas, anywhere in Europe, stitched together from free sources:
//
//   Mapbox Search Box  — the backbone: name, position, address, phone, website.
//   OpenStreetMap      — best effort (public Overpass servers are flaky and the
//                        main one bans busy IPs): screens, Wikidata, a photo.
//   Wikidata/Commons   — photos with a free licence, one search per area. The
//                        author and licence are shown on the cinema's page.
//   WebTic             — Italian cinemas' booking system: showtimes, screens and
//                        a link straight to the seat picker for one show.
//
// No database: every upstream call goes through fetchJson's server cache, which
// is shared between users and keyed by URL. Searches are snapped to a ~10 km
// grid so neighbours share one cached call per week.
//
// Mapbox and WebTic answer in a fraction of a second, OpenStreetMap when it
// feels like it. So a cinema's page opens on cinemaSoon(), which does not wait
// for the slow ones, and fills in the rest from cinemaById() as it arrives.
//
// A cinema's id is its own position ("45.46220_9.18558"): the detail page
// re-runs the (cached) area search around it and picks the cinema at distance 0.
// ============================================================================

import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { fetchJson } from '@/lib/providers/http';
import { stripTags } from '@/lib/providers/socialPreview';

// The public token is meant for browsers and should be URL-restricted, which
// blocks server calls: set MAPBOX_TOKEN (server only) once you restrict it.
const TOKEN = process.env.MAPBOX_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
const WEEK = 7 * 24 * 3600;
const RADIUS_M = 15_000;
const UA = { 'User-Agent': 'TheFriendsArchive/1.0 (cinemas near a user)' };
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

export interface Cinema {
  id: string;
  name: string;
  lat: number;
  lon: number;
  address: string | null;
  website: string | null;
  phone: string | null;
  screens: number | null;
  wikidata: string | null;
  image: string | null;
  /** WebTic local id — set when the cinema sells tickets through WebTic. */
  webticId: number | null;
  /** OSM's word for wheelchair access: yes, limited, no. */
  wheelchair?: string | null;
  /** Metres from the searched point. */
  distance?: number;
}

type Partial_ = Omit<Cinema, 'id' | 'distance'> & { confirmed?: boolean };

// Mapbox files production companies, agencies and directors' offices under
// "cinema" too. A Mapbox-only place survives when its name says cinema and
// nothing says business. Seen by OSM or WebTic as well = a cinema, whatever its name.
// ponytail: name heuristic; hand the leftovers to Gemini if noise stays visible.
const CINEMA_WORD = /\b(cin[eé]ma?s?|cine|kino|multisala|multiplex|cineplex|cinema ?city|uci|the space|path[eé]|ugc|mk2|odeon|cineworld|vue|yelmo|cinesa|kinepolis|arthouse|filmhouse|filmtheater|filmtheatre|bioscoop|cin[eé]polis|cineteca|cineforum|arena)\b/i;
const BUSINESS_WORD = /\b(production|productions|produzion[ei]|prod|post-production|agency|agenzia|scout|s\.?r\.?l|s\.?p\.?a|gmbh|ltd|casting|studios?|comunicazione|communication|distribution|distribuzione)\b/i;
const looksLikeCinema = (name: string) => CINEMA_WORD.test(name) && !BUSINESS_WORD.test(name.replace(/cin[eé]ma le studio/i, ''));
const blank = { address: null, website: null, phone: null, screens: null, wikidata: null, image: null, webticId: null, wheelchair: null };

/** WebTic names arrive in capitals: "COLOSSEO MILANO" → "Colosseo Milano". */
const titleCase = (s: string) =>
  s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s'(-])\p{L}/gu, (m) => m.toUpperCase()) : s;

const cinemaId = (lat: number, lon: number) => `${lat.toFixed(5)}_${lon.toFixed(5)}`;

export function parseCinemaId(id: string): { lat: number; lon: number } | null {
  const m = /^(-?\d{1,2}\.\d{5})_(-?\d{1,3}\.\d{5})$/.exec(id);
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : null;
}

/** Great-circle distance in metres. */
export function distance(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

// ── Name matching ───────────────────────────────────────────────────────────
// "CINEMA TEATRO DANTE - Castellanza" and "Cine-Teatro Dante" are one place.
const NOISE = /\b(cinema|cine|cinemas|multisala|multiplex|teatro|theatre|theater|kino|sala|the|il|la|lo|di|del|della|spazio)\b/g;
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
export const nameKey = (s: string) =>
  plain(s).replace(/[^a-z0-9 ]/g, ' ').replace(NOISE, ' ').split(/\s+/).filter((w) => w.length > 1);

// "UGC Odéon" and "MK2 Odéon" are neighbours, not one place.
// Gaumont is left out on purpose: its cinemas are being renamed Pathé.
export const chainOf = (s: string) => /\b(uci|ugc|mk2|pathe|the space|notorious)\b/.exec(plain(s))?.[0];

export function sameName(a: string, b: string): boolean {
  const [x, y] = [chainOf(a), chainOf(b)];
  if (x && y && x !== y) return false;
  const A = nameKey(a);
  const B = new Set(nameKey(b));
  if (!A.length || !B.size) return false;
  const shared = A.filter((w) => B.has(w)).length;
  return shared / Math.min(A.length, B.size) >= 0.5;
}

// ── Sources ─────────────────────────────────────────────────────────────────

interface MapboxFeature {
  geometry: { coordinates: [number, number] };
  properties: { name: string; full_address?: string; poi_category_ids?: string[]; metadata?: { phone?: string; website?: string } };
}

async function fromMapbox(lat: number, lon: number): Promise<Partial_[]> {
  if (!TOKEN) return [];
  const res = await fetchJson<{ features?: MapboxFeature[] }>(
    `https://api.mapbox.com/search/searchbox/v1/category/cinema?proximity=${lon},${lat}&limit=25&access_token=${TOKEN}`,
    undefined, 6000, WEEK
  );
  return (res?.features ?? [])
    .map((f) => ({
      ...blank,
      name: f.properties.name,
      lon: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      address: f.properties.full_address ?? null,
      phone: f.properties.metadata?.phone ?? null,
      website: f.properties.metadata?.website ?? null,
    }));
}

interface OsmElement {
  lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string>;
}

export const commonsFile = (file: string) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/^File:/, ''))}?width=1200`;

/** Only Commons files: any other link in `image` has no known licence, and is often a web page. */
function osmPhoto(t: Record<string, string>): string | null {
  const file = [t.wikimedia_commons, t.image].map((v) => /(?:^|commons\.wikimedia\.org\/wiki\/)(File:[^?#]+)/.exec(v ?? '')?.[1]).find(Boolean);
  if (!file) return null;
  try {
    return commonsFile(decodeURIComponent(file));
  } catch {
    return commonsFile(file);
  }
}

/**
 * The first real answer. The next one is tried as soon as one fails, or is
 * still silent after `patience` ms: a sleeping server must not hold the line.
 */
export function firstAnswer<T>(tries: (() => Promise<T | null>)[], patience: number): Promise<T | null> {
  return new Promise((resolve) => {
    let next = 0;
    let waiting = 0;
    let timer: ReturnType<typeof setTimeout>;
    const start = () => {
      clearTimeout(timer);
      if (next === tries.length) return;
      waiting++;
      timer = setTimeout(start, patience);
      tries[next++]().catch(() => null).then((answer) => {
        waiting--;
        if (answer !== null) {
          next = tries.length;
          clearTimeout(timer);
          resolve(answer);
        } else if (next < tries.length) start();
        else if (waiting === 0) resolve(null);
      });
    };
    start();
  });
}

// Remembered by area, not by server: otherwise a dead first server is asked
// again on every visit, even when the second one's answer is already here.
// Throws when nobody answered, so that a failure is never remembered.
const osmArea = unstable_cache(
  async (lat: number, lon: number): Promise<Partial_[]> => {
    const found = await askOsm(lat, lon);
    if (!found) throw new Error('no OpenStreetMap server answered');
    return found;
  },
  ['cinemas-osm-1'],
  { revalidate: WEEK }
);

// All of them down: leave them alone for two minutes instead of making everyone wait.
let osmDownUntil = 0;

async function fromOsm(lat: number, lon: number): Promise<Partial_[]> {
  if (Date.now() < osmDownUntil) return [];
  return osmArea(lat, lon).catch(() => {
    osmDownUntil = Date.now() + 120_000;
    return [];
  });
}

async function askOsm(lat: number, lon: number): Promise<Partial_[] | null> {
  const data = encodeURIComponent(
    `[out:json][timeout:20];nwr["amenity"="cinema"](around:${RADIUS_M + 8000},${lat},${lon});out center tags;`
  );
  const elements = await firstAnswer(
    OVERPASS.map((server) => async () => (await fetchJson<{ elements?: OsmElement[] }>(`${server}?data=${data}`, UA, 6000, WEEK))?.elements ?? null),
    1200
  );
  return elements?.flatMap((el) => {
    const t = el.tags ?? {};
    const la = el.lat ?? el.center?.lat;
    const lo = el.lon ?? el.center?.lon;
    if (!t.name || la == null || lo == null) return [];
    const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
    return [{
      ...blank,
      name: t.name,
      lat: la,
      lon: lo,
      address: [street, t['addr:city']].filter(Boolean).join(', ') || null,
      website: t.website ?? t['contact:website'] ?? null,
      phone: t.phone ?? t['contact:phone'] ?? null,
      screens: Number(t.screen) || null,
      wikidata: /^Q\d+$/.test(t.wikidata ?? '') ? t.wikidata : null,
      image: osmPhoto(t),
      wheelchair: t.wheelchair ?? null,
    }];
  }) ?? null;
}

export interface WikiPhoto {
  title: string; // Q-id
  pageimage?: string;
  coordinates?: { lat: number; lon: number }[];
  entityterms?: { label?: string[]; alias?: string[] };
}

/**
 * Every cinema on Wikidata around here that has a photo. The ordinary search
 * API, not SPARQL: that one is throttled to a request a minute and times out on Paris.
 */
async function fromWikidata(lat: number, lon: number): Promise<WikiPhoto[]> {
  const found: WikiPhoto[] = [];
  // 50 photos is the API's page; Paris, the densest city we know, needs three.
  for (let offset = 0; offset < 200; offset += 50) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2',
      generator: 'search', gsrnamespace: '0', gsrlimit: '50', gsroffset: String(offset),
      gsrsearch: `nearcoord:${(RADIUS_M + 8000) / 1000}km,${lat},${lon} haswbstatement:P31=Q41253 haswbstatement:P18`,
      prop: 'coordinates|pageimages|entityterms', colimit: '50', piprop: 'name', pilimit: '50', wbetterms: 'label|alias', uselang: 'en',
    });
    const res = await fetchJson<{ continue?: { gsroffset?: number }; query?: { pages?: WikiPhoto[] } }>(
      `https://www.wikidata.org/w/api.php?${params}`, UA, 5000, WEEK
    );
    found.push(...(res?.query?.pages ?? []));
    if (!res?.continue?.gsroffset) break;
  }
  return found;
}

/**
 * The photo of exactly this cinema, or null: a neighbour's photo is worse than
 * none, so being close is never enough — OSM must link the two, or every word
 * of the shorter name must be in the longer one.
 */
export function photoFor(c: Pick<Cinema, 'name' | 'lat' | 'lon' | 'wikidata'>, photos: WikiPhoto[]): { image: string; wikidata: string } | null {
  const named = (other: string) => {
    const [short, long] = [nameKey(c.name), nameKey(other)].sort((a, b) => a.length - b.length);
    return sameName(c.name, other) && short.every((w) => long.includes(w));
  };
  const hit =
    photos.find((p) => p.title === c.wikidata) ??
    photos.find((p) => {
      const at = p.coordinates?.[0];
      return !!at && distance(c.lat, c.lon, at.lat, at.lon) < 250 &&
        [...(p.entityterms?.label ?? []), ...(p.entityterms?.alias ?? [])].some(named);
    });
  return hit?.pageimage ? { image: commonsFile(hit.pageimage), wikidata: hit.title } : null;
}

/** Who took a Commons photo and under which licence — most of them require saying so. */
export async function photoCredit(image: string | null) {
  const file = /\/Special:FilePath\/([^?]+)/.exec(image ?? '')?.[1];
  if (!file) return null;
  const res = await fetchJson<{
    query?: { pages?: { imageinfo?: { extmetadata?: Record<string, { value?: string }> }[] }[] };
  }>(
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist%7CLicenseShortName%7CLicenseUrl&titles=File:${file}`,
    UA, 5000, WEEK
  );
  const meta = res?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata;
  return {
    page: `https://commons.wikimedia.org/wiki/File:${file}`,
    author: stripTags(meta?.Artist?.value ?? '') || null,
    license: meta?.LicenseShortName?.value ?? null,
    licenseUrl: meta?.LicenseUrl?.value ?? null,
  };
}

interface WebticLocal { LocalId: number; Description: string; Town: string; Lat: number; Lng: number }

// The portal list is ~2 MB, close to Next's cache limit; the part we use is
// 40 KB, so that is what is kept, for a day, shared by every server instance.
// Throws when WebTic is down, so that an empty list is never remembered.
const webticList = unstable_cache(async (): Promise<WebticLocal[]> => {
  const res = await fetchJson<{
    Data?: {
      WebticLocals?: Record<string, WebticLocal>;
      WebticTitles?: Record<string, { ClassType?: string; Provinces?: { Locals: { LocalId: number }[] }[] }>;
    };
  }>('https://restapi.webtic.it/WebticPortal/WebticPortalData', UA, 8000, 0, {});
  const data = res?.Data;
  if (!data?.WebticLocals) throw new Error('WebTic did not answer');
  // Only places currently showing films — the list also has theatres and box offices.
  const showingFilms = new Set<number>();
  for (const t of Object.values(data.WebticTitles ?? {})) {
    if (t.ClassType !== 'Cinema') continue;
    for (const p of t.Provinces ?? []) for (const l of p.Locals) showingFilms.add(l.LocalId);
  }
  return Object.values(data.WebticLocals)
    .filter((l) => showingFilms.has(l.LocalId))
    .map(({ LocalId, Description, Town, Lat, Lng }) => ({ LocalId, Description, Town, Lat, Lng }));
}, ['webtic-locals-1'], { revalidate: 24 * 3600 });

const webticLocals = () => webticList().catch((): WebticLocal[] => []);

// ── Merge ───────────────────────────────────────────────────────────────────

/** Same place: very close, or close with a matching name. */
const samePlace = (a: Partial_, b: Partial_) => {
  const d = distance(a.lat, a.lon, b.lat, b.lon);
  return d < 40 || (d < 250 && sameName(a.name, b.name));
};

/** The nearest one that matches, not the first: around Odéon three cinemas share the name. */
export const nearestSame = (list: Partial_[], c: Partial_) =>
  list.reduce((best, m, i) => {
    if (!samePlace(m, c)) return best;
    const to = (x: Partial_) => distance(x.lat, x.lon, c.lat, c.lon);
    return best === -1 || to(m) < to(list[best]) ? i : best;
  }, -1);

function mergeInto(base: Partial_, extra: Partial_): Partial_ {
  const out = { ...base };
  for (const k of Object.keys(blank) as (keyof typeof blank)[]) {
    if (out[k] == null && extra[k] != null) (out as Record<string, unknown>)[k] = extra[k];
  }
  return out;
}

/** One area's sources, asked once per page however many parts of it need them. */
const sourcesAround = cache((lat: number, lon: number) => ({
  mapbox: fromMapbox(lat, lon),
  osm: fromOsm(lat, lon),
  webtic: webticLocals(),
  photos: fromWikidata(lat, lon),
}));

/** `patience`: ms to wait for the slow sources (OpenStreetMap, Wikidata) before going on without them. */
export async function cinemasNear(lat: number, lon: number, patience?: number): Promise<Cinema[]> {
  // ~5 km cells: small enough that a city's centre is in its own cell (Mapbox
  // returns at most 25 places per call), big enough to share the cache.
  const cLat = Math.round(lat * 20) / 20;
  const cLon = Math.round(lon * 20) / 20;
  const from = sourcesAround(cLat, cLon);
  const soon = <T,>(list: Promise<T[]>) =>
    patience === undefined ? list : Promise.race([list, new Promise<T[]>((r) => setTimeout(r, patience, []))]);
  const [mapbox, osm, webtic, photos] = await Promise.all([from.mapbox, soon(from.osm), from.webtic, soon(from.photos)]);

  // Copies: the sources are shared, and the merge writes on these.
  const merged: Partial_[] = mapbox.map((c) => ({ ...c }));
  for (const c of osm) {
    const i = nearestSame(merged, c);
    if (i === -1) merged.push({ ...c, confirmed: true });
    else merged[i] = { ...mergeInto(merged[i], c), confirmed: true };
  }

  // WebTic: by position when it has one, else by town + name.
  for (const w of webtic) {
    const hit = merged.find((m) =>
      w.Lat
        ? distance(m.lat, m.lon, w.Lat, w.Lng) < 800 && sameName(m.name, w.Description)
        : sameName(m.name, w.Description) && (m.address ?? '').toLowerCase().includes(w.Town.toLowerCase())
    );
    if (hit) {
      hit.webticId ??= w.LocalId;
      hit.confirmed = true;
    } else if (w.Lat && distance(cLat, cLon, w.Lat, w.Lng) < RADIUS_M + 8000) {
      merged.push({ ...blank, name: titleCase(w.Description), lat: w.Lat, lon: w.Lng, address: w.Town, webticId: w.LocalId, confirmed: true });
    }
  }

  return merged
    .filter((c) => c.confirmed || looksLikeCinema(c.name))
    .map(({ confirmed: _, ...c }) => (c.image ? c : { ...c, ...photoFor(c, photos) }))
    .map((c) => ({ ...c, id: cinemaId(c.lat, c.lon), distance: Math.round(distance(lat, lon, c.lat, c.lon)) }))
    .filter((c) => c.distance <= RADIUS_M)
    .sort((a, b) => a.distance - b.distance);
}

/**
 * One cinema by id, without waiting for the slow sources: enough to open its
 * page. Details can be missing. One that only they know is waited for.
 */
export async function cinemaSoon(id: string): Promise<Cinema | null> {
  const at = parseCinemaId(id);
  if (!at) return null;
  return (await cinemasNear(at.lat, at.lon, 700)).find((c) => c.id === id) ?? cinemaById(id);
}

/** One cinema by id. Its own Wikidata page is the last try for a photo, when the area search missed it. */
export async function cinemaById(id: string): Promise<Cinema | null> {
  const at = parseCinemaId(id);
  if (!at) return null;
  const near = await cinemasNear(at.lat, at.lon);
  // Another area's search may place it some metres away (nearest first): still the same cinema.
  const hit = near.find((c) => c.id === id) ?? near.find((c) => (c.distance ?? Infinity) < 60);
  const cinema = hit ? { ...hit, id } : null;
  if (!cinema || cinema.image || !cinema.wikidata) return cinema;
  const wd = await fetchJson<{
    entities: Record<string, { claims?: { P18?: Array<{ mainsnak?: { datavalue?: { value?: string } } }> } }>;
  }>(`https://www.wikidata.org/wiki/Special:EntityData/${cinema.wikidata}.json`, UA, 5000, WEEK);
  const file = wd?.entities?.[cinema.wikidata]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  return file ? { ...cinema, image: commonsFile(file) } : cinema;
}

// ── Showtimes (WebTic) ──────────────────────────────────────────────────────

export interface Show {
  performanceId: number;
  start: string; // local ISO, e.g. "2026-12-10T16:50:00"
  screen: string;
  buyUrl: string;
}
export interface Film {
  eventId: number;
  title: string;
  originalTitle: string | null;
  year: string | null;
  duration: string | null;
  poster: string | null;
  tags: string[];
  shows: Show[];
}

interface WebticEvent {
  EventId: number; Title: string; OriginalTitle?: string; Year?: string; Duration?: string; Picture?: string;
  Properties?: string[]; Type?: string;
  Days?: { Performances: { PerformanceId: number; StartTime: string; ScreenName?: string; Screen?: string }[] }[];
}

/** This week's programme. [] when the cinema isn't on WebTic or it's down. */
export async function showtimes(webticId: number): Promise<Film[]> {
  const res = await fetchJson<{ DS?: { Scheduling?: { Events?: WebticEvent[] } } }>(
    `https://secure.webtic.it/api/wtjsonservices.ashx?localid=${webticId}&trackid=33&wtid=getFullScheduling`,
    UA, 10_000, 3 * 3600
  );
  return (res?.DS?.Scheduling?.Events ?? [])
    .filter((e) => !e.Type || e.Type === 'CINEMA')
    .map((e) => ({
      eventId: e.EventId,
      title: e.Title.replace(/^\([A-Z]{2}\)\s*/, ''),
      originalTitle: e.OriginalTitle?.trim() || null,
      year: e.Year?.trim() || null,
      duration: e.Duration?.trim() || null,
      poster: e.Picture ? `https://secure.webtic.it/api/${e.Picture}` : null,
      tags: e.Properties ?? [],
      shows: (e.Days ?? []).flatMap((d) => d.Performances).map((p) => ({
        performanceId: p.PerformanceId,
        start: p.StartTime,
        screen: p.ScreenName ?? p.Screen ?? '',
        // The seat picker for exactly this show. WebTic asks the buyer to sign
        // in to WebTic, then returns them to the same show.
        buyUrl: `https://secure.webtic.it/angwt/webtic.aspx?lng=it&lid=${webticId}&tpl=blue&kid=33#/shoppingmode/it/33/${webticId}/${e.EventId}/${p.PerformanceId}`,
      })),
    }))
    .filter((f) => f.shows.length > 0);
}

const FORMATS: [RegExp, string][] = [
  [/IMAX/, 'IMAX'], [/ATM/, 'Dolby Atmos'], [/^ISENSE/, 'iSense'], [/^4K/, '4K'], [/^3D/, '3D'], [/^XL/, 'XL screen'],
  [/^35MM/, '35 mm'], [/^(O\.V\.|SUB-IT)/, 'Original language'],
];

/** A cinema at a glance, read from its programme. `now` is Italian local time, like WebTic's. */
export function programmeFacts(films: Film[], now: string) {
  const ahead = films
    .flatMap((f) => f.shows.map((s) => ({ ...s, title: f.title })))
    .filter((s) => s.start >= now)
    .sort((a, b) => a.start.localeCompare(b.start));
  const tags = films.flatMap((f) => f.tags.map((t) => t.toUpperCase()));
  return {
    next: ahead[0] ?? null,
    shows: ahead.length,
    screens: new Set(ahead.map((s) => s.screen).filter(Boolean)).size,
    formats: FORMATS.filter(([re]) => tags.some((t) => re.test(t))).map(([, label]) => label),
  };
}

/** Turn-by-turn in whatever maps app the phone prefers. */
export const directionsUrl = (c: Pick<Cinema, 'lat' | 'lon'>) =>
  `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}`;

/** One film's programme at one WebTic cinema, matched by title (Italian or original). */
export async function filmAt(webticId: number, title: string): Promise<Film | null> {
  const want = nameKey(title).join(' ');
  if (!want) return null;
  const films = await showtimes(webticId);
  return (
    films.find((f) => [f.title, f.originalTitle ?? ''].some((t) => nameKey(t).join(' ') === want)) ?? null
  );
}
