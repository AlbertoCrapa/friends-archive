// ============================================
// Instagram — everything inside a public post: the caption, every slide with
// its own caption, and the video with its sound.
// Server-only, signed out, one post at a time, nothing stored.
//
// Three doors, tried in order, because Instagram closes one now and then:
//   A. the post's page, which carries the post as JSON for link previews: the
//      only one that also gives the caption of each slide
//   B. the GraphQL question Instagram's own site asks for signed-out visitors
//   C. the embed page blogs use
// When all three are shut the caller falls back to oEmbed (socialPreview.ts).
// Private and age-restricted posts stay shut in all three, and that is right.
// ============================================

import { decodeEntities, fetchPublic, type LinkPreview, type PostSlide } from './socialPreview';

const BOT = { 'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', Accept: 'text/html' };
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const APP_ID = '936619743392459';
// Instagram retires these now and then. The current one is in yt-dlp's
// yt_dlp/extractor/instagram.py, next to the same query name.
const QUERY = 'PolarisLoggedOutDesktopWWWPostRootContentQuery';
const DOC_ID = process.env.INSTAGRAM_DOC_ID || '27130156389949648';
const MAX_PAGE_BYTES = 4_000_000;
const TIMEOUT_MS = 8000;

/** The shape shared by doors A and B. Every field may be missing. */
interface Media {
  user?: { username?: string } | null;
  caption?: { text?: string } | null;
  image_versions2?: { candidates?: { url?: string }[] } | null;
  video_versions?: { url?: string }[] | null;
  video_dash_manifest?: string | null;
  carousel_media?: Media[] | null;
}

export function isInstagram(raw: string): boolean {
  try {
    return /(^|\.)instagram\.com$/.test(new URL(raw).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** The post's code from /p/, /reel/, /reels/, /tv/ and /<name>/reel/ addresses. */
export function postCode(raw: string): string | null {
  return /instagram\.com\/(?:(?!share\/)[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,})/i.exec(raw)?.[1] ?? null;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** The code in the address is the post's number, written in base 64. */
export function codeToId(code: string): string {
  // Private posts carry 28 extra characters after the code.
  const short = code.length > 28 ? code.slice(0, -28) : code;
  return [...short].reduce((n, c) => n * 64n + BigInt(ALPHABET.indexOf(c)), 0n).toString();
}

/**
 * The smallest picture track and the sound, which Instagram keeps as separate
 * files: a 32 MB reel is 8 MB this way, and the model takes both as they are.
 */
export function smallestTracks(manifest: string): { videoUrl?: string; audioUrl?: string } {
  const tracks = [...manifest.matchAll(/<Representation\b([^>]*)>[\s\S]*?<BaseURL>([^<]+)</g)]
    .map(([, attrs, url]) => ({
      audio: /audio\/|mp4a/.test(attrs),
      bandwidth: Number(/\bbandwidth="(\d+)"/.exec(attrs)?.[1] ?? Infinity),
      url: decodeEntities(url.trim()),
    }))
    .sort((a, b) => a.bandwidth - b.bandwidth);
  return { videoUrl: tracks.find((t) => !t.audio)?.url, audioUrl: tracks.find((t) => t.audio)?.url };
}

function toSlide(m: Media, main?: string): PostSlide {
  const caption = m.caption?.text?.trim();
  const tracks = m.video_dash_manifest ? smallestTracks(m.video_dash_manifest) : {};
  return {
    caption: caption && caption !== main ? caption : undefined,
    // No sizes are given; the first one is the largest.
    imageUrl: m.image_versions2?.candidates?.[0]?.url,
    ...(tracks.videoUrl ? tracks : { videoUrl: m.video_versions?.at(-1)?.url }),
  };
}

export function fromMedia(m: Media | null | undefined): LinkPreview | null {
  if (!m) return null;
  const text = m.caption?.text?.trim() ?? '';
  const slides = (m.carousel_media?.length ? m.carousel_media : [m])
    .map((s) => toSlide(s, text))
    .filter((s) => s.imageUrl || s.videoUrl);
  if (!text && slides.length === 0) return null;
  return { text, author: m.user?.username, imageUrl: slides[0]?.imageUrl, slides };
}

/** Door A: the post inside the page's own JSON. */
export function readPostPage(html: string): LinkPreview | null {
  for (const [, json] of html.matchAll(/<script\b[^>]*\bdata-sjs[^>]*>(\{[\s\S]+?\})<\/script>/g)) {
    if (!json.includes('if_not_gated_logged_out')) continue;
    let media: Media | null = null;
    try {
      // It sits a dozen levels down, in wrappers that change: look for the key.
      JSON.parse(json, (key, value) => {
        if (key === 'xig_polaris_media' && value?.if_not_gated_logged_out) media ??= value.if_not_gated_logged_out;
        return value;
      });
    } catch {
      continue;
    }
    const post = fromMedia(media);
    if (post) return post;
  }
  return null;
}

/** Door B: ask for a token, then ask for the post by its number. */
async function askGraphql(code: string): Promise<LinkPreview | null> {
  const home = await fetch('https://www.instagram.com/', {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Site': 'none' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  const lsd = /\["LSD",\[\],\{"token":"([^"]+)"/.exec(await home.text())?.[1];
  if (!lsd) return null;
  const cookie = home.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = /csrftoken=([^;]+)/.exec(cookie)?.[1];

  const res = await fetch('https://www.instagram.com/api/graphql', {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'X-IG-App-ID': APP_ID,
      'X-FB-Friendly-Name': QUERY,
      'X-FB-LSD': lsd,
      ...(csrf ? { 'X-CSRFToken': csrf } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      Origin: 'https://www.instagram.com',
      Referer: `https://www.instagram.com/p/${code}/`,
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Dest': 'empty',
    },
    body: new URLSearchParams({
      lsd,
      fb_api_caller_class: 'RelayModern',
      fb_api_req_friendly_name: QUERY,
      server_timestamps: 'true',
      variables: JSON.stringify({ media_id: codeToId(code) }),
      doc_id: DOC_ID,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  const json = (await res.json()) as { data?: { xig_polaris_media?: { if_not_gated_logged_out?: Media | null } | null } };
  return fromMedia(json.data?.xig_polaris_media?.if_not_gated_logged_out);
}

interface EmbedNode {
  display_url?: string;
  video_url?: string;
  owner?: { username?: string };
  edge_media_to_caption?: { edges?: { node?: { text?: string } }[] };
  edge_sidecar_to_children?: { edges?: { node: EmbedNode }[] };
}

/** Door C: the embed page. A single photo has no data here; oEmbed covers it. */
export function readEmbedPage(html: string): LinkPreview | null {
  const quoted = /"contextJSON":("(?:[^"\\]|\\.)*")/.exec(html)?.[1];
  if (!quoted) return null;
  const node = (JSON.parse(JSON.parse(quoted)) as { gql_data?: { shortcode_media?: EmbedNode } | null }).gql_data?.shortcode_media;
  if (!node) return null;
  const children = node.edge_sidecar_to_children?.edges?.map((e) => e.node);
  const slides = (children?.length ? children : [node])
    .map((n) => ({ imageUrl: n.display_url, videoUrl: n.video_url }))
    .filter((s) => s.imageUrl || s.videoUrl);
  const text = node.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() ?? '';
  if (!text && slides.length === 0) return null;
  return { text, author: node.owner?.username, imageUrl: slides[0]?.imageUrl, slides };
}

export type Door = 'page' | 'graphql' | 'embed';

/** The whole post, or null when it is not public or every door is shut. */
export async function readInstagram(raw: string, doors: Door[] = ['page', 'graphql', 'embed']): Promise<LinkPreview | null> {
  let code = postCode(raw);
  for (const door of doors) {
    try {
      let post: LinkPreview | null = null;
      if (door === 'page') {
        // The app's "share" links hold no code: they redirect to the real address.
        const page = await fetchPublic(code ? `https://www.instagram.com/p/${code}/` : raw, MAX_PAGE_BYTES, BOT, TIMEOUT_MS);
        code ??= page ? postCode(page.url) : null;
        post = page && code ? readPostPage(page.bytes.toString('utf8')) : null;
      } else if (code && door === 'graphql') {
        post = await askGraphql(code);
      } else if (code) {
        const page = await fetchPublic(`https://www.instagram.com/p/${code}/embed/captioned/`, MAX_PAGE_BYTES, BOT, TIMEOUT_MS);
        post = page ? readEmbedPage(page.bytes.toString('utf8')) : null;
      }
      if (post) return post;
    } catch {
      // Shut, slow or changed shape: try the next one.
    }
    // The one line that tells which door broke, in the hosting logs.
    console.warn(`[instagram] door "${door}" gave nothing`);
  }
  return null;
}
