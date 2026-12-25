// ============================================================================
// Cinemas, anywhere in Europe, stitched together from free sources:
//
//   Mapbox Search Box  — the backbone: name, position, address, phone, website.
//   OpenStreetMap      — best effort (public Overpass servers are flaky and the
//                        main one bans busy IPs): screens, Wikidata, a photo.
//   Wikidata/Commons   — a photo, when OSM links the cinema to Wikidata.
//   WebTic             — Italian cinemas' booking system: showtimes, screens and
//                        a link straight to the seat picker for one show.
//
// No database: every upstream call goes through fetchJson's server cache, which
// is shared between users and keyed by URL. Searches are snapped to a ~10 km
// grid so neighbours share one cached call per week.
//
// A cinema's id is its own position ("45.46220_9.18558"): the detail page
// re-runs the (cached) area search around it and picks the cinema at distance 0.
// ============================================================================

import { fetchJson } from '@/lib/providers/http';

// The public token is meant for browsers and should be URL-restricted, which
// blocks server calls: set MAPBOX_TOKEN (server only) once you restrict it.
const TOKEN = process.env.MAPBOX_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
const WEEK = 7 * 24 * 3600;
const RADIUS_M = 15_000;
const UA = { 'User-Agent': 'TheFriendArchive/1.0 (cinemas near a user)' };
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
const blank = { address: null, website: null, phone: null, screens: null, wikidata: null, image: null, webticId: null };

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
export const nameKey = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(NOISE, ' ').split(/\s+/).filter((w) => w.length > 1);

export function sameName(a: string, b: string): boolean {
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

const commonsFile = (file: string) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/^File:/, ''))}?width=1200`;

async function fromOsm(lat: number, lon: number): Promise<Partial_[]> {
  const data = encodeURIComponent(
    `[out:json][timeout:20];nwr["amenity"="cinema"](around:${RADIUS_M + 8000},${lat},${lon});out center tags;`
  );
  for (const server of OVERPASS) {
    const res = await fetchJson<{ elements?: OsmElement[] }>(`${server}?data=${data}`, UA, 8000, WEEK);
    if (!res?.elements) continue;
    return res.elements.flatMap((el) => {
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
        image: t.image?.startsWith('https://') ? t.image
          : t.wikimedia_commons?.startsWith('File:') ? commonsFile(t.wikimedia_commons) : null,
      }];
    });
  }
  return [];
}

interface WebticLocal { LocalId: number; Description: string; Town: string; Lat: number; Lng: number }

// The portal list is ~2 MB — over Next's fetch-cache limit — so it is kept in
// memory instead, once per server instance per day.
// ponytail: per-instance memo; move to a table if cold starts make it hurt.
let webticMemo: { at: number; locals: WebticLocal[] } | null = null;

async function webticLocals(): Promise<WebticLocal[]> {
  if (webticMemo && Date.now() - webticMemo.at < 24 * 3600_000) return webticMemo.locals;
  const res = await fetchJson<{
    Data?: {
      WebticLocals?: Record<string, WebticLocal>;
      WebticTitles?: Record<string, { ClassType?: string; Provinces?: { Locals: { LocalId: number }[] }[] }>;
    };
  }>('https://restapi.webtic.it/WebticPortal/WebticPortalData', UA, 15_000, 0, {});
  const data = res?.Data;
  if (!data?.WebticLocals) return webticMemo?.locals ?? [];
  // Only places currently showing films — the list also has theatres and box offices.
  const showingFilms = new Set<number>();
  for (const t of Object.values(data.WebticTitles ?? {})) {
    if (t.ClassType !== 'Cinema') continue;
    for (const p of t.Provinces ?? []) for (const l of p.Locals) showingFilms.add(l.LocalId);
  }
  const locals = Object.values(data.WebticLocals).filter((l) => showingFilms.has(l.LocalId));
  webticMemo = { at: Date.now(), locals };
  return locals;
}

// ── Merge ───────────────────────────────────────────────────────────────────

/** Same place: very close, or close with a matching name. */
const samePlace = (a: Partial_, b: Partial_) => {
  const d = distance(a.lat, a.lon, b.lat, b.lon);
  return d < 40 || (d < 250 && sameName(a.name, b.name));
};

function mergeInto(base: Partial_, extra: Partial_): Partial_ {
  const out = { ...base };
  for (const k of Object.keys(blank) as (keyof typeof blank)[]) {
    if (out[k] == null && extra[k] != null) (out as Record<string, unknown>)[k] = extra[k];
  }
  return out;
}

export async function cinemasNear(lat: number, lon: number): Promise<Cinema[]> {
  // ~5 km cells: small enough that a city's centre is in its own cell (Mapbox
  // returns at most 25 places per call), big enough to share the cache.
  const cLat = Math.round(lat * 20) / 20;
  const cLon = Math.round(lon * 20) / 20;
  const [mapbox, osm, webtic] = await Promise.all([fromMapbox(cLat, cLon), fromOsm(cLat, cLon), webticLocals()]);

  const merged: Partial_[] = [];
  merged.push(...mapbox);
  for (const c of osm) {
    const i = merged.findIndex((m) => samePlace(m, c));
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
    .map(({ confirmed: _, ...c }) => c)
    .map((c) => ({ ...c, id: cinemaId(c.lat, c.lon), distance: Math.round(distance(lat, lon, c.lat, c.lon)) }))
    .filter((c) => c.distance <= RADIUS_M)
    .sort((a, b) => a.distance - b.distance);
}

/** One cinema by id, with a Wikidata photo when nothing else had one. */
export async function cinemaById(id: string): Promise<Cinema | null> {
  const at = parseCinemaId(id);
  if (!at) return null;
  const cinema = (await cinemasNear(at.lat, at.lon)).find((c) => c.id === id) ?? null;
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
