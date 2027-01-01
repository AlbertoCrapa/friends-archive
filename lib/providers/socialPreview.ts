// ============================================
// Social link preview — what a pasted post says about itself.
// Server-only. Turns any link (Instagram, TikTok, YouTube, X, Facebook,
// Reddit, a blog…) into the caption text and one image, for the recognizer.
//
// The big platforms publish oEmbed endpoints that answer without a key and
// carry the full caption; everything else falls back to the og: tags a page
// prints for link previews, fetched as Facebook's preview bot because that is
// the visitor most sites are written to answer.
// ============================================

import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { fetchJson } from './http';

export interface LinkPreview {
  /** Caption / title / description, joined. Never empty. */
  text: string;
  /** Who posted it, when the platform says — a distributor's name is a clue. */
  author?: string;
  imageUrl?: string;
  /** The whole post, when the platform lets us read it (Instagram). */
  slides?: PostSlide[];
}

/** One picture or video of a post. A reel is a post with a single slide. */
export interface PostSlide {
  /** This slide's own caption, when it is not the post's. */
  caption?: string;
  imageUrl?: string;
  videoUrl?: string;
  /** The sound, when it is kept in a file of its own. */
  audioUrl?: string;
}

/** A file on its way to the model. */
export interface PostPart {
  mimeType: string;
  data: string;
  /** Said to the model just before the file. */
  label?: string;
}

const BOT_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const TIMEOUT_MS = 6000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 4_000_000;

/**
 * Only public web hosts. A pasted link is fetched by OUR server, so without
 * this it could be pointed at localhost or the cloud metadata address. This is
 * the cheap look at the name; fetchPublic() below checks where it resolves.
 */
export function isPublicUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || host.startsWith('[')) return null;
  if (/^\d+(\.\d+){3}$/.test(host)) return null;
  if (/\.(local|internal|localhost)$/.test(host)) return null;
  return url;
}

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const)
  PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');

/** True for loopback, private, link-local, multicast and other non-internet addresses. */
export function isPrivateAddress(address: string, family: number): boolean {
  // BlockList matches IPv4-mapped IPv6 (::ffff:10.0.0.1) against the IPv4 rules.
  return PRIVATE.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * GET a member-supplied URL: every hop, redirects included, must resolve to a
 * public address, and the body is read only up to `maxBytes`.
 * ponytail: the name is resolved again by fetch itself, so a DNS server that
 * changes its answer in between still passes; pin the address if that matters.
 */
export async function fetchPublic(raw: string, maxBytes: number, headers?: Record<string, string>, timeoutMs = TIMEOUT_MS): Promise<{ url: string; type: string; bytes: Buffer; whole: boolean } | null> {
  const signal = AbortSignal.timeout(timeoutMs);
  let next = raw;
  for (let hop = 0; hop < 5; hop++) {
    const url = isPublicUrl(next);
    if (!url) return null;
    const addresses = await lookup(url.hostname, { all: true });
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address, a.family))) return null;
    const res = await fetch(url, { headers, redirect: 'manual', signal, cache: 'no-store' });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      next = new URL(location, url).toString();
      continue;
    }
    if (!res.ok || !res.body) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        break;
      }
    }
    return { url: url.toString(), type: res.headers.get('content-type')?.split(';')[0] ?? '', bytes: Buffer.concat(chunks), whole: size <= maxBytes };
  }
  return null;
}

interface OEmbed {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
  /** X puts the tweet in here as markup, with no title. */
  html?: string;
}

/** The keyless oEmbed endpoint for a host, or null to use og: tags. */
function oembedUrl(url: URL): string | null {
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const q = encodeURIComponent(url.toString());
  if (host === 'instagram.com') return `https://www.instagram.com/api/v1/oembed/?url=${q}`;
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return `https://www.tiktok.com/oembed?url=${q}`;
  if (host === 'youtube.com' || host === 'youtu.be') return `https://www.youtube.com/oembed?format=json&url=${q}`;
  if (host === 'x.com' || host === 'twitter.com') return `https://publish.twitter.com/oembed?omit_script=1&url=${q}`;
  return null;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export const stripTags = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** og:/twitter:/description meta tags, whatever order the attributes come in. */
export function readMetaTags(html: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (key && value && !(key in tags)) tags[key] = decodeEntities(value).trim();
  }
  const title = /<title[^>]*>([^<]*)/i.exec(html)?.[1];
  if (title && !tags.title) tags.title = decodeEntities(title).trim();
  return tags;
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const page = await fetchPublic(url, MAX_HTML_BYTES, { 'User-Agent': BOT_UA, Accept: 'text/html,*/*' });
    return page?.bytes.toString('utf8') ?? null;
  } catch {
    return null;
  }
}

async function fromOgTags(url: URL): Promise<LinkPreview | null> {
  const html = await fetchText(url.toString());
  if (!html) return null;
  const m = readMetaTags(html);
  const parts = [m['og:title'] ?? m['twitter:title'] ?? m.title, m['og:description'] ?? m['twitter:description'] ?? m.description];
  const text = [...new Set(parts.filter(Boolean))].join('\n\n');
  const imageUrl = m['og:image'] ?? m['twitter:image'];
  if (!text && !imageUrl) return null;
  return { text: text || url.toString(), imageUrl, author: m['og:site_name'] };
}

/** Caption + image for a public link, or null when nothing readable came back. */
export async function fetchLinkPreview(raw: string): Promise<LinkPreview | null> {
  const url = isPublicUrl(raw);
  if (!url) return null;

  const endpoint = oembedUrl(url);
  if (endpoint) {
    const o = await fetchJson<OEmbed>(endpoint, { 'User-Agent': BOT_UA }, TIMEOUT_MS);
    const text = o?.title?.trim() || (o?.html ? stripTags(o.html) : '');
    if (o && (text || o.thumbnail_url)) {
      return { text: text || url.toString(), author: o.author_name, imageUrl: o.thumbnail_url };
    }
  }
  const page = await fromOgTags(url);
  // A missing or private post is a page titled "Instagram" and nothing else.
  const site = url.hostname.split('.').at(-2);
  return page && !page.imageUrl && page.text.toLowerCase() === site ? null : page;
}

/** The preview image as base64 for the model, or null (too big, not an image, blocked). */
export async function fetchImageBase64(
  raw: string,
  maxBytes = MAX_IMAGE_BYTES
): Promise<{ mimeType: string; data: string } | null> {
  try {
    const image = await fetchPublic(raw, maxBytes);
    if (!image?.whole || !image.type.startsWith('image/')) return null;
    return { mimeType: image.type, data: image.bytes.toString('base64') };
  } catch {
    return null;
  }
}

/**
 * What one request to the model may carry. Base64 adds a third, and Google
 * asks for the whole request to stay under 20 MB.
 */
const MAX_POST_BYTES = 14_000_000;
const MEDIA_TIMEOUT_MS = 12_000;

async function fetchMedia(url: string | undefined, kind: 'image' | 'video' | 'audio'): Promise<{ mimeType: string; bytes: Buffer } | null> {
  if (!url) return null;
  try {
    const file = await fetchPublic(url, MAX_POST_BYTES, undefined, MEDIA_TIMEOUT_MS);
    if (!file?.whole) return null;
    // A sound track alone is still served as video/mp4.
    if (kind === 'audio') return { mimeType: 'audio/mp4', bytes: file.bytes };
    return file.type.startsWith(`${kind}/`) ? { mimeType: file.type, bytes: file.bytes } : null;
  } catch {
    return null;
  }
}

/**
 * Every slide as files for the model, in order, inside MAX_POST_BYTES. Pictures
 * and sound go first because they are small; a video that does not fit leaves
 * its cover and its sound behind.
 */
export async function fetchSlides(slides: PostSlide[]): Promise<PostPart[]> {
  const files = await Promise.all(
    slides.map(async (s) => {
      const [video, audio, image] = await Promise.all([fetchMedia(s.videoUrl, 'video'), fetchMedia(s.audioUrl, 'audio'), fetchMedia(s.imageUrl, 'image')]);
      return { video, audio, image };
    })
  );
  let left = MAX_POST_BYTES;
  const fits = (f: { bytes: Buffer } | null) => {
    if (!f || f.bytes.length > left) return false;
    left -= f.bytes.length;
    return true;
  };
  const light = files.map((f) => ({ image: fits(f.image), audio: fits(f.audio) }));
  const video = files.map((f) => fits(f.video));

  return files.flatMap((f, i) => {
    const caption = slides[i].caption;
    const label = `Slide ${i + 1} of ${slides.length}.${caption ? ` Its caption: ${caption}` : ''}`;
    const kept = [video[i] ? f.video : light[i].image ? f.image : null, light[i].audio ? f.audio : null].filter((x) => x !== null);
    return kept.map((x, n) => ({ mimeType: x.mimeType, data: x.bytes.toString('base64'), label: n === 0 ? label : undefined }));
  });
}
