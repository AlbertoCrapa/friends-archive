// The Friends Archive — offline copies for the installed app on this device.
// Registered once the app is installed or a member turns a group's offline
// mode on (lib/offline.ts).
//
// Opening a page (Home, a group, News, Cinemas, a person, a profile): STALE
// WHILE REVALIDATE. The last copy is on screen at once — that is what makes the
// app open fast — while the live one is fetched behind it; the page then
// refreshes itself to the live data (InstalledApp in
// components/features/groups/OfflineApp.tsx).
// Data and in-app navigation: NETWORK FIRST. Online you always get the live
// archive, and every good answer is kept, so offline you get the last one.
// Build assets and posters: CACHE FIRST. A hashed chunk never changes, and a
// poster that is already on the device does not need fetching twice.
//
// Cache names must start with "fa-": signing out deletes everything that does.

const PAGES = 'fa-pages';
const RSC = 'fa-rsc';
const STATIC = 'fa-static';
const DATA = 'fa-data';
const IMAGES = 'fa-posters';
const EXTRA = 'fa-extra';
/** The signed-in sections: everything a member can reach from the tabs. */
const SECTION = /^\/(dashboard|search|groups|news|cinemas|people|profile)(\/|$)/;
const API = ['/api/external-details', '/api/item-story', '/api/ratings', '/api/cinemas', '/api/showtimes'];
// Same list as PROVIDER_IMAGE_HOSTS in lib/utils.ts. All three let us read the
// picture (CORS), so a copy costs its real size, some 50 KB.
const IMAGE_HOSTS = ['image.tmdb.org', 'covers.openlibrary.org', 'media.rawg.io'];
const IMAGE_LIMIT = 300;
// Pictures from anywhere else come back opaque, and Chrome bills each of those
// at several MB of quota no matter its size: a few, or the pages do not fit.
const EXTRA_LIMIT = 30;
const MINUTE = 60_000;

self.addEventListener('install', () => self.skipWaiting());
// 'fa-images' held posters as opaque copies, up to 2 GB of quota: let it go.
self.addEventListener('activate', (event) => event.waitUntil(Promise.all([self.clients.claim(), empty('fa-images')])));

// The app asks for its main sections by name, so they open offline even if
// nobody has been on them yet.
self.addEventListener('message', (event) => {
  const paths = event.data?.keep;
  if (Array.isArray(paths)) event.waitUntil(Promise.allSettled(paths.map(keepPage)));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.searchParams.has('__probe')) return;

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/_next/static/')) {
      event.respondWith(cacheFirst(event, STATIC));
    } else if (SECTION.test(url.pathname)) {
      if (request.mode === 'navigate') event.respondWith(staleWhileRevalidate(event));
      else if (!url.searchParams.has('_rsc')) event.respondWith(networkFirst(event, PAGES));
      else {
        // Moving inside the app only fetches the page's data, which cannot be
        // opened on its own: once it is here, keep the whole page too. After
        // it, not beside it, so the server's caches are already warm. Links
        // loaded ahead of a tap do not count.
        const visited = !request.headers.has('next-router-prefetch');
        event.respondWith(networkFirst(event, RSC, 100, visited ? () => keepPage(url.pathname) : undefined));
      }
    } else if (request.mode === 'navigate') {
      event.respondWith(fetch(request).catch(offlinePage));
    } else if (url.pathname.startsWith('/icon')) {
      event.respondWith(networkFirst(event, PAGES));
    } else if (API.includes(url.pathname)) {
      event.respondWith(networkFirst(event, DATA));
    }
  } else if (IMAGE_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(event, IMAGES, IMAGE_LIMIT));
  } else if (request.destination === 'image') {
    // Cinema photos and logos, news pictures: other people's sites. Network
    // first, because an opaque error looks just like a picture: a bad minute on
    // their side must not stick.
    event.respondWith(networkFirst(event, EXTRA, EXTRA_LIMIT));
  } else if (url.pathname.startsWith('/rest/v1/')) {
    // Supabase reads: comments, verdicts, statuses opened from an item sheet,
    // your favourite cinemas.
    event.respondWith(networkFirst(event, DATA));
  }
});

/**
 * A page is kept under its bare path: `?type=book&item=…` only changes what the
 * client shows, and an offline open with any of them should find the copy.
 * React Server Component fetches (`_rsc`) are a different body for the same
 * path, so they keep their full URL, and so does the data under /api.
 */
function keyOf(request) {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.searchParams.has('_rsc') || url.pathname.startsWith('/api/')) return request.url;
  return url.origin + url.pathname;
}

/** A redirect (signed out → /login) or an error is not a copy of anything. */
async function save(cacheName, key, response, limit) {
  if (!(response.ok || response.type === 'opaque') || response.redirected) return;
  const page = cacheName === PAGES && response.headers.get('content-type')?.includes('text/html') ? response.clone() : null;
  const cache = await caches.open(cacheName);
  const spare = limit ? null : response.clone();
  try {
    await cache.put(key, response);
  } catch (error) {
    // Out of room. What a member reads comes before what it looks like.
    if (!spare) throw error;
    await Promise.all([empty(EXTRA), empty(IMAGES)]);
    await cache.put(key, spare);
  }
  if (page) await saveFiles(await page.text());
  if (limit) {
    const keys = await cache.keys();
    // Oldest first: keys come back in insertion order.
    await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((old) => cache.delete(old)));
  }
}

/** One by one: a cache deleted whole keeps its room until nobody holds it open. */
async function empty(cacheName) {
  if (!(await caches.has(cacheName))) return;
  const cache = await caches.open(cacheName);
  await Promise.all((await cache.keys()).map((key) => cache.delete(key)));
  await caches.delete(cacheName);
}

/** The scripts and styles a page names: without them its copy is a dead picture. */
async function saveFiles(html) {
  const found = html.match(/static\/(?:chunks|css)\/[^"'\\\s<>]+?\.(?:js|css)/g) ?? [];
  const cache = await caches.open(STATIC);
  await Promise.allSettled(
    [...new Set(found)].map(async (file) => (await cache.match(`/_next/${file}`)) || cache.add(`/_next/${file}`)),
  );
}

/** A whole copy of a page, unless the one here is recent. What a group holds changes by the minute, news does not. */
async function keepPage(path) {
  if (!SECTION.test(path)) return;
  const key = self.location.origin + path;
  const kept = await (await caches.open(PAGES)).match(key, { ignoreVary: true });
  const age = kept ? Date.now() - Date.parse(kept.headers.get('date') ?? '') : Infinity;
  if (age < (/^\/(dashboard|groups)/.test(path) ? 2 : 60) * MINUTE) return;
  await save(PAGES, key, await fetch(key, { headers: { accept: 'text/html' } }));
}

async function networkFirst(event, cacheName, limit, then) {
  const key = keyOf(event.request);
  try {
    const response = await fetch(event.request);
    // Kept behind the answer, never before it: a page that streams must stream.
    event.waitUntil(
      save(cacheName, key, response.clone(), limit)
        .then(then)
        .catch(() => null),
    );
    return response;
  } catch (error) {
    const hit = await caches.match(key, { ignoreVary: true });
    if (hit) return hit;
    if (event.request.mode === 'navigate') return offlinePage();
    throw error;
  }
}

/**
 * The kept copy now, the network into the cache behind it. No copy yet (first
 * open on this device): plain network first.
 * ponytail: a copy from before a deploy names chunks the new deploy no longer
 * serves; saveFiles put them in fa-static with it, and the refresh after load
 * brings the new build. Old chunks are never pruned, only dropped at sign-out.
 */
async function staleWhileRevalidate(event) {
  const key = keyOf(event.request);
  const hit = await caches.match(key, { ignoreVary: true });
  if (!hit) return networkFirst(event, PAGES);
  event.waitUntil(
    fetch(event.request)
      .then((response) => save(PAGES, key, response))
      .catch(() => null),
  );
  return hit;
}

async function cacheFirst(event, cacheName, limit) {
  const { request } = event;
  const hit = await (await caches.open(cacheName)).match(request.url, { ignoreSearch: cacheName === STATIC, ignoreVary: true });
  if (hit) return hit;
  const readable = cacheName === IMAGES && (await readableImage(request.url));
  const response = readable || (await fetch(request));
  // Beside the answer: a copy that does not fit must not cost the picture.
  event.waitUntil(save(cacheName, request.url, response.clone(), limit).catch(() => null));
  return response;
}

/** Asked for again when the browser holds it from a plain <img>: that answer may lack the permission to read it. */
function readableImage(url) {
  const cors = { mode: 'cors', credentials: 'omit' };
  return fetch(url, cors)
    .catch(() => fetch(url, { ...cors, cache: 'reload' }))
    .catch(() => null);
}

/** Instead of the browser's own error, which in an installed app is a dead end. */
function offlinePage() {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Offline</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0b0b0f;color:#fafafa;font:16px/1.55 system-ui,sans-serif}main{max-width:20rem;padding:1.5rem;text-align:center}h1{font-size:1.375rem;letter-spacing:-.02em;margin:0 0 .5rem}p{color:#a1a1aa;margin:0 0 1.5rem}a{display:inline-block;background:#fafafa;color:#0b0b0f;padding:.75rem 1.25rem;border-radius:10px;font-weight:600;text-decoration:none}.again{display:block;margin-top:.5rem;background:none;color:#a1a1aa}</style>
<main><h1>Not on this device yet</h1><p>You are offline, and this page has not been opened here before. Open it once with a connection and it will be here next time.</p><a href="/dashboard">Back to Home</a><a class="again" href="">Try again</a></main></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}
