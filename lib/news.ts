// ============================================================================
// News: the wire. Public RSS from several newsrooms, no key, stitched into one
// feed. Server-side on Next's shared cache (30 min): 11 small calls per half
// hour for the whole app, however many people read it.
//
// What makes it NEWS and not a pile of posts:
//   * every story is typed (news / trailer / review / feature), how-to guides
//     and link digests are dropped, and nothing older than ten days gets in
//   * the same story from two newsrooms is ONE story with two sources
//   * relate() ties stories to what the reader's groups actually keep
//
// We show headline, photo, time and the feed's own one-line summary, and link
// out to the article: no article text is copied.
// ============================================================================

import { decodeEntities, stripTags } from './providers/socialPreview';


export type NewsSection = 'Film' | 'TV' | 'Games' | 'Books';
export type NewsKind = 'news' | 'trailer' | 'review' | 'feature';

export interface NewsItem {
  title: string;
  url: string;
  image: string | null;
  /** ISO time. Undated stories never get in: a wire is ordered by time. */
  date: string;
  summary: string | null;
  source: string;
  section: NewsSection;
  kind: NewsKind;
  tags: string[];
  /** Other newsrooms carrying the same story. */
  also: { source: string; url: string }[];
}

const FEEDS: { section: NewsSection; source: string; url: string }[] = [
  { section: 'Film', source: 'The Guardian', url: 'https://www.theguardian.com/film/rss' },
  { section: 'Film', source: 'Variety', url: 'https://variety.com/v/film/feed/' },
  { section: 'Film', source: 'Deadline', url: 'https://deadline.com/v/film/feed/' },
  { section: 'TV', source: 'The Guardian', url: 'https://www.theguardian.com/tv-and-radio/rss' },
  { section: 'TV', source: 'Variety', url: 'https://variety.com/v/tv/feed/' },
  { section: 'TV', source: 'Deadline', url: 'https://deadline.com/v/tv/feed/' },
  { section: 'Games', source: 'The Guardian', url: 'https://www.theguardian.com/games/rss' },
  { section: 'Games', source: 'Eurogamer', url: 'https://www.eurogamer.net/feed/news' },
  { section: 'Games', source: 'Polygon', url: 'https://www.polygon.com/rss/index.xml' },
  { section: 'Books', source: 'The Guardian', url: 'https://www.theguardian.com/books/rss' },
  { section: 'Books', source: 'Literary Hub', url: 'https://lithub.com/feed/' },
];

const PER_FEED = 30;
const MAX_AGE = 10 * 86_400_000;

/** Null = not a story at all (walkthroughs, link digests). */
export function kindOf(title: string, tags: string[]): NewsKind | null {
  const has = (re: RegExp) => tags.some((t) => re.test(t));
  if (has(/^guides?$/i) || /^(how to|where to find|what time)\b|\b(where to watch|quiz|crossword|walkthrough)\b|\bdaily: /i.test(title)) return null;
  if (/\breview\b/i.test(title)) return 'review';
  if (/\b(trailer|teaser)\b/i.test(title)) return 'trailer';
  if (
    has(/^(features?|columns?|commentary|opinion|polygon lists|reading lists|craft and criticism)$|^best of 20/i) ||
    /^(the )?(top )?\d+ |\b(best|top|favou?rite|greatest)\b.*\b(of|to|in) |\b(ranked|explained)\b|^[‘“].*[’”]: /i.test(title)
  )
    return 'feature';
  return 'news';
}

const raw = (item: string, name: string) =>
  (item.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();

const https = (url: string | undefined) => (url && /^https:\/\//.test(url) ? url : null);

/** The feed's standfirst: its first sentence or two, never the article. */
function summaryOf(html: string): string | null {
  // Guardian escapes its markup and puts the standfirst in the first <p>.
  const markup = decodeEntities(html);
  const text = stripTags(markup.match(/<p>([\s\S]*?)<\/p>/)?.[1] ?? markup).replace(/^spoiler alert:.*/i, '');
  if (text.length < 20) return null;
  if (text.length <= 180) return text;
  const cut = text.slice(0, 180);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–—-]+$/, '')}…`;
}

export function parseRss(xml: string, source: string, section: NewsSection, limit = PER_FEED): NewsItem[] {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].slice(0, limit).flatMap(([, item]) => {
    const title = stripTags(raw(item, 'title'));
    const url = https(decodeEntities(raw(item, 'link')));
    const time = Date.parse(raw(item, 'pubDate'));
    if (!title || !url || Number.isNaN(time)) return [];
    const tags = [...item.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/g)].map(([, c]) => stripTags(c.replace(/<!\[CDATA\[|\]\]>/g, '')));
    const kind = kindOf(title, tags);
    if (!kind) return [];
    const image = [...item.matchAll(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/g)]
      .map(([t]) => ({ w: Number(t.match(/width="(\d+)"/)?.[1] ?? 0), url: https(decodeEntities(t.match(/\burl="([^"]+)"/)?.[1] ?? '')) }))
      .filter((i) => i.url)
      .sort((a, b) => b.w - a.w)[0]?.url;
    return [{ title, url, image: image ?? null, date: new Date(time).toISOString(), summary: summaryOf(raw(item, 'description')), source, section, kind, tags, also: [] }];
  });
}

// ── Text matching ───────────────────────────────────────────────────────────

const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const COMMON = new Set('about after again been before best book books could director excl exclusive film films first from game games have into just movie movies more most much netflix news over release review season says series show star stars than that their them they this trailer what when where which will with year years your 2026 2027'.split(' '));
const keywords = (title: string) => new Set(norm(title).split(' ').filter((w) => w.length > 3 && !COMMON.has(w)));

/** Same story, two newsrooms: enough rare words in common, about the same day. */
function sameStory(a: NewsItem, b: NewsItem): boolean {
  if (a.source === b.source || a.kind !== b.kind) return false;
  if (Math.abs(Date.parse(a.date) - Date.parse(b.date)) > 48 * 3_600_000) return false;
  const [x, y] = [keywords(a.title), keywords(b.title)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= 3 && shared / Math.min(x.size, y.size) >= 0.4;
}

/** Newest first, one entry per story. */
export function merge(items: NewsItem[], now = Date.now()): NewsItem[] {
  const out: NewsItem[] = [];
  const seen = new Set<string>();
  for (const item of [...items].sort((a, b) => (a.date < b.date ? 1 : -1))) {
    const age = now - Date.parse(item.date);
    // Feeds pin evergreen lists for months, and a few post-date an article.
    if (seen.has(item.url) || age > MAX_AGE || age < -3_600_000) continue;
    seen.add(item.url);
    // ponytail: O(n²) over ~200 headlines; index by keyword if feeds multiply.
    const twin = out.find((o) => sameStory(o, item));
    if (!twin) out.push({ ...item, also: [] });
    else if (twin.source !== item.source && !twin.also.some((a) => a.source === item.source)) {
      twin.also.push({ source: item.source, url: item.url });
      twin.image ??= item.image;
    }
  }
  return out;
}

export async function news(): Promise<NewsItem[]> {
  const feeds = await Promise.all(
    FEEDS.map(async ({ url, source, section }) => {
      // Not metered, not JSON: plain fetch on Next's shared cache, never throws.
      // One newsroom down is one newsroom missing, not an empty page.
      const xml = await fetch(url, {
        headers: { 'User-Agent': 'TheFriendsArchive/1.0 (news)' },
        signal: AbortSignal.timeout(5000),
        next: { revalidate: 1800 },
      })
        .then((r) => (r.ok ? r.text() : null))
        .catch(() => null);
      return xml ? parseRss(xml, source, section) : [];
    })
  );
  return merge(feeds.flat());
}

// ── What everyone is writing about ──────────────────────────────────────────

export interface Topic {
  label: string;
  /** URLs of the stories about it, newest first. */
  urls: string[];
}

/** Section words are tags too ("Film", "Books"), and never a subject. */
const GENERIC = /^(film|films|movies?|books?|games?|gaming|television|tv|culture|news|features?|fiction|reviews?|christmas|global|streaming|trailers?|box office|obituar(y|ies)|fantasy|horror|comedy|drama|action|adventure|anime|animation|indie|romance|thrillers?|science fiction|documentary)$/i;

/**
 * Subjects several newsrooms are on at once: a tag that at least three stories
 * name in the headline, from two sources. No AI, no trend service.
 */
export function topics(items: NewsItem[], limit = 6): Topic[] {
  const labels = new Map<string, string>();
  const taggedBy = new Map<string, Set<string>>();
  for (const i of items) {
    for (const t of i.tags) {
      const n = norm(t);
      if (n.length < 4 || !/\p{L}/u.test(n) || GENERIC.test(t)) continue;
      if (!labels.has(n)) labels.set(n, t);
      taggedBy.set(n, (taggedBy.get(n) ?? new Set()).add(i.source));
    }
  }
  const found = [...labels].flatMap(([n, label]) => {
    // One word is as likely a genre ("Fantasy") as a name ("Fortnite"): it takes
    // two newsrooms filing under it to count.
    if (!n.includes(' ') && taggedBy.get(n)!.size < 2) return [];
    const about = items.filter((i) => ` ${norm(i.title)} `.includes(` ${n} `));
    const sources = new Set(about.flatMap((i) => [i.source, ...i.also.map((a) => a.source)]));
    return about.length >= 3 && sources.size >= 2 ? [{ label, urls: about.map((i) => i.url) }] : [];
  });
  // "Avengers" and "Avengers: Doomsday", "Emily in Paris" and its star: keep the
  // biggest, and skip a subject whose stories are mostly already covered.
  const out: Topic[] = [];
  for (const t of found.sort((a, b) => b.urls.length - a.urls.length || b.label.length - a.label.length)) {
    if (!out.some((o) => t.urls.filter((u) => o.urls.includes(u)).length > t.urls.length / 2)) out.push(t);
  }
  return out.slice(0, limit);
}

// ── "About something you keep" ──────────────────────────────────────────────

export interface Relation {
  /** What the reader has: a title in a group, or a person they follow. */
  label: string;
  /** Where it lives: the group's name, or null for a followed person. */
  group: string | null;
  href: string;
}
export type Story = NewsItem & { related: Relation | null };

const TYPE_SECTION: Record<string, NewsSection> = { movie: 'Film', tv_series: 'TV', book: 'Books', video_game: 'Games' };
const base = (title: string) => norm(title.split(/[:–—]| - /)[0]);

/**
 * Ties a story to a kept title or a followed person. Strict on purpose: a film
 * called "Her" must not light up every headline with "her" in it. So a title
 * counts only as an exact tag, in quotes in the headline, or as a long phrase;
 * and a franchise ("Dune: Part Two" → "Dune: Part Three") only tag to tag.
 */
export function relate(
  items: NewsItem[],
  titles: { id: string; title: string; type: string; group_id: string; group: string }[],
  people: { id: number; name: string }[]
): Story[] {
  const kept = titles.map((t) => ({ ...t, n: norm(t.title), base: base(t.title) })).filter((t) => t.n.length > 1);
  const followed = people.map((p) => ({ ...p, n: norm(p.name) })).filter((p) => p.n.includes(' '));

  return items.map((item) => {
    const headline = ` ${norm(item.title)} `;
    const tags = item.tags.filter((t) => !GENERIC.test(t));
    const exact = new Set(tags.map(norm));
    const bases = new Set(tags.filter((t) => t.includes(':')).map(base).concat([...exact]));
    const quoted = new Set([...item.title.matchAll(/[‘“"']([^‘“"”]{2,80}?)[’”"'](?=[^\p{L}]|$)/gu)].map(([, q]) => norm(q)));

    const person = followed.find((p) => exact.has(p.n) || headline.includes(` ${p.n} `));
    if (person) return { ...item, related: { label: person.name, group: null, href: `/people/${person.id}` } };

    const hits = kept.filter(
      (t) =>
        exact.has(t.n) || quoted.has(t.n) ||
        (t.n.length >= 10 && t.n.includes(' ') && headline.includes(` ${t.n} `)) ||
        (t.base.length >= 4 && t.title.includes(':') && bases.has(t.base))
    );
    // The same name as a book and a film: prefer the one this section is about.
    const hit = hits.find((t) => TYPE_SECTION[t.type] === item.section) ?? hits[0];
    return { ...item, related: hit ? { label: hit.title, group: hit.group, href: `/groups/${hit.group_id}?item=${hit.id}` } : null };
  });
}

/** The front page's lead: fresh, pictured, and either everywhere or about something you keep. */
export function pickLead(stories: Story[], hot: Topic[] = [], now = Date.now()): Story | null {
  const score = (s: Story) =>
    s.also.length * 2 +
    Math.min(hot.find((t) => t.urls.includes(s.url))?.urls.length ?? 0, 6) / 2 +
    (s.related ? 1.5 : 0) +
    (s.summary ? 0.5 : 0) -
    (now - Date.parse(s.date)) / (12 * 3_600_000);
  return stories
    .filter((s) => s.image && (s.kind === 'news' || s.kind === 'trailer'))
    .reduce<Story | null>((best, s) => (!best || score(s) > score(best) ? s : best), null);
}
