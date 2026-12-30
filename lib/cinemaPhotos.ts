// ============================================================================
// Every photo of one cinema we can show, for the gallery on its page:
//
//   Wikimedia Commons   its photo and the rest of its category, free licence.
//   Its own website     halls, seats, foyer. Those pages are mostly posters and
//                       promotions, so Gemini picks the real photos. The app
//                       links to them where they are, never copies them, and
//                       names the site.
//
// One look per cinema per month, for everybody; a failed one is tried again the
// next day. At most 100 looks a day, so that photos can never use up the Gemini
// quota the list import and the link reader live on.
// ============================================================================

import { unstable_cache } from 'next/cache';
import { chainOf, commonsFile, photoCredit, type Cinema } from '@/lib/cinemas';
import { fetchJson } from '@/lib/providers/http';
import { pickCinemaPhotos } from '@/lib/providers/gemini';
import { fetchImageBase64, fetchPublic, stripTags } from '@/lib/providers/socialPreview';
import { rateGuard } from '@/lib/rateGuard';
import { callsToday } from '@/lib/usage/record';

export interface CinemaPicture {
  src: string;
  /** Where it comes from: the Commons file page, or the cinema's site. */
  page: string;
  credit: string;
}

const MONTH = 30 * 24 * 3600;
const MAX = 8;
const UA = { 'User-Agent': 'TheFriendsArchive/1.0 (cinema photos)' };

// ── Wikimedia Commons ───────────────────────────────────────────────────────

interface CommonsPage {
  title: string;
  imageinfo?: { mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value?: string }> }[];
}

async function fromCommons(cinema: Cinema): Promise<CinemaPicture[]> {
  const main = await photoCredit(cinema.image);
  const first = cinema.image && main ? [{ src: cinema.image, page: main.page, credit: [main.author, main.license].filter(Boolean).join(', ') || 'Wikimedia Commons' }] : [];
  if (!cinema.wikidata) return first;
  const claims = await fetchJson<{ claims?: { P373?: { mainsnak?: { datavalue?: { value?: string } } }[] } }>(
    `https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&property=P373&entity=${cinema.wikidata}`, UA, 5000, MONTH
  );
  const category = claims?.claims?.P373?.[0]?.mainsnak?.datavalue?.value;
  if (!category) return first;
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2',
    generator: 'categorymembers', gcmtype: 'file', gcmlimit: '30', gcmtitle: `Category:${category}`,
    prop: 'imageinfo', iiprop: 'mime|size|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const res = await fetchJson<{ query?: { pages?: CommonsPage[] } }>(`https://commons.wikimedia.org/w/api.php?${params}`, UA, 5000, MONTH);
  const rest = (res?.query?.pages ?? [])
    .filter((p) => p.imageinfo?.[0]?.mime === 'image/jpeg' && (p.imageinfo[0].width ?? 0) >= 800)
    .map((p) => {
      const meta = p.imageinfo![0].extmetadata;
      return {
        src: commonsFile(p.title.replace(/ /g, '_')),
        page: `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
        credit: [stripTags(meta?.Artist?.value ?? ''), meta?.LicenseShortName?.value].filter(Boolean).join(', ') || 'Wikimedia Commons',
      };
    });
  const key = (src: string) => decodeURIComponent(src).replace(/ /g, '_');
  return [...first, ...rest.filter((p) => !first.some((f) => key(f.src) === key(p.src)))];
}

// ── The cinema's own website ────────────────────────────────────────────────

const PLACE_PAGE = /(sala|sale\b|struttur|chi-siamo|about|storia|galler|foto|photo|il-cinema|infocinema|^\/(cinema|teatro)\/?$|la-multisala|il-teatro|servizi|spazi|location|affitt|tecnolog|informazioni|contatti|bistrot|kino|salles?\b)/i;
const PLACE_FILE = /(sala|sale[-_\d.]|poltron|intern[oi]|foyer|platea|galleria|palco|estern[oi]|facciata|ingresso|insegna|atrio|cabina|schermo|struttura|auditorium|salle|facade|saal|seats)/i;
const NOT_A_PHOTO = /(logo|icon|sprite|poster|locandin|avatar|pixel|badge|placeholder|sponsor|partner|screenshot|compleann|newsletter)/i;

/** Page builders serve a small or blurred version first: ask for the real one. */
export const fullSize = (src: string) =>
  /static\.wixstatic\.com\/media\/[^/]+\/v1\//.test(src)
    ? src.replace(/\/v1\/.*$/, '/v1/fill/w_1280,h_800,al_c,q_80/photo.jpg')
    : src.replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|webp)$)/i, '');

/** Likely photos in a page, in order. Photos are JPEG or WebP; PNG is what graphics are. */
export function photosIn(html: string, base: string): string[] {
  const found: string[] = [];
  const add = (raw: string | undefined) => {
    if (!raw || raw.startsWith('data:')) return;
    try {
      const url = new URL(raw.replace(/&amp;/g, '&').replace(/&#0?38;/g, '&'), base);
      url.protocol = 'https:';
      if (/\.(jpe?g|webp)\b/i.test(url.href) && !NOT_A_PHOTO.test(url.pathname)) found.push(url.href);
    } catch {}
  };
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}=["']([^"']+)["']`, 'i').exec(tag)?.[1];
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    if (!NOT_A_PHOTO.test(attr(tag, 'alt') ?? '')) add(attr(tag, 'data-src') ?? attr(tag, 'data-lazy-src') ?? attr(tag, 'src'));
  }
  for (const m of html.matchAll(/background(?:-image)?\s*:\s*url\((?:&quot;|["'])?([^"')&]+)/gi)) add(m[1]);
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+\.(?:jpe?g|webp))["']/gi)) add(m[1]);
  return [...new Map(found.map((u) => [fullSize(u), u])).values()];
}

async function readPage(url: string) {
  const res = await fetchPublic(url, 1_500_000, { ...UA, Accept: 'text/html' }).catch(() => null);
  return res?.type.includes('html') ? { url: res.url, html: res.bytes.toString('utf8') } : null;
}

/** The photos of the place on its site. null when it could not tell: site down, no answer from the model. */
export async function lookAtSite(site: string, name: string): Promise<string[] | null> {
  const home = await readPage(site);
  if (!home) return null;
  const { hostname } = new URL(home.url);
  const links = [...home.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)].flatMap(([, href]) => {
    try {
      const url = new URL(href.replace(/&amp;/g, '&'), home.url);
      return url.hostname === hostname && url.href !== home.url && PLACE_PAGE.test(url.pathname) && !/\.\w{3,4}$/.test(url.pathname) ? [url.href] : [];
    } catch {
      return [];
    }
  });
  const pages = await Promise.all([...new Set(links)].slice(0, 4).map(readPage));
  // Files named after a part of the place first, then the pages about it: the
  // home page is mostly this week's films.
  const named = (src: string) => (PLACE_FILE.test(new URL(src).pathname) ? 0 : 1);
  const candidates = [...new Set([...pages, home].flatMap((p) => (p ? photosIn(p.html, p.url) : [])))]
    .sort((a, b) => named(a) - named(b))
    .slice(0, 16);
  const images = (await Promise.all(candidates.map(async (src) => ({ src, image: await fetchImageBase64(src, 1_000_000) })))).filter((c) => c.image !== null);
  if (images.length === 0) return [];
  const picked = await pickCinemaPhotos(name, images.map((c) => c.image!));
  return picked?.map((i) => fullSize(images[i].src)) ?? null;
}

const PER_DAY = 100;
const overMinute = rateGuard(8, 60_000);
const today = () => new Date().toISOString().slice(0, 10);

export interface Look {
  day: string;
  photos: string[] | null;
}

// Every try is remembered, failed ones too. Out of budget is not a try: it
// throws, nothing is remembered, and the next visit asks again.
const lookOnce = unstable_cache(
  async (site: string, name: string, _attempt: number): Promise<Look> => {
    const used = await callsToday('cinema-photos');
    if (used === null || used >= PER_DAY || overMinute('gemini')) throw new Error('photo budget spent');
    return { day: today(), photos: await lookAtSite(site, name) };
  },
  ['cinema-site-photos-2'],
  { revalidate: MONTH }
);

/** Follow the remembered tries to the one that worked. One new try a day, five a month. */
export async function firstGoodLook(look: (attempt: number) => Promise<Look>, day: string): Promise<string[]> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const tried = await look(attempt);
    if (tried.photos) return tried.photos;
    if (tried.day === day) break;
  }
  return [];
}

/**
 * The site when it is about this one cinema. A chain's front page, or one page
 * shared by several cinemas, would put another place's seats here.
 */
export function ownSite(cinema: Pick<Cinema, 'id' | 'name' | 'website'>, around: Pick<Cinema, 'id' | 'website'>[]): string | null {
  const parse = (w: string | null) => {
    try {
      return w ? new URL(/^https?:\/\//i.test(w) ? w : `https://${w}`) : null;
    } catch {
      return null;
    }
  };
  const same = (u: URL) => u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '');
  const url = parse(cinema.website);
  if (!url || /(^|\.)(facebook|instagram|google|tripadvisor|wikipedia)\.\w+$/i.test(url.hostname)) return null;
  if (chainOf(cinema.name) && url.pathname.length <= 1) return null;
  const shared = around.some((c) => {
    const other = c.id !== cinema.id ? parse(c.website) : null;
    return !!other && same(other) === same(url);
  });
  return shared ? null : url.href;
}

export async function cinemaPhotos(cinema: Cinema, around: Cinema[]): Promise<CinemaPicture[]> {
  const site = ownSite(cinema, around);
  const [commons, own] = await Promise.all([
    fromCommons(cinema).catch(() => []),
    site ? firstGoodLook((n) => lookOnce(site, cinema.name, n), today()).catch(() => []) : [],
  ]);
  const host = site ? new URL(site).hostname.replace(/^www\./, '') : '';
  return [...commons.slice(0, MAX), ...own.map((src) => ({ src, page: site!, credit: host }))].slice(0, MAX + 4);
}
