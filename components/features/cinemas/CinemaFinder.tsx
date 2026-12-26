'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { LocateFixed, MapPin, Search } from 'lucide-react';
import type { Map as MapboxMap, Marker } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Cinema } from '@/lib/cinemas';
import { mainCinemas, withSavedIds } from '@/lib/cinemaRank';
import { favouriteCinemas } from '@/lib/favouriteCinemas';
import { isOffline, useOffline } from '@/lib/offline';
import { createClient } from '@/lib/supabase/client';
import { CinemaPhoto } from './CinemaPhoto';
import { FavouriteCinemaButton } from './FavouriteCinemaButton';

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
/** Last searched point, rounded to ~1 km, kept on this device only. */
const LAST_KEY = 'fa:cinemas:last';
const AREA_TTL_MS = 14 * 24 * 3600_000;
/** Raise it when the list gains data: areas saved before are then asked for again. */
const AREA_VERSION = 2;
const EUROPE: [number, number] = [10.5, 47];

type Status = 'idle' | 'locating' | 'loading' | 'done' | 'denied' | 'error';

const km = (m?: number) => (m == null ? '' : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

export function CinemaFinder() {
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [found, setCinemas] = useState<Cinema[]>([]);
  const [saved, setSaved] = useState<Cinema[]>([]);
  const cinemas = useMemo(() => withSavedIds(found, saved), [found, saved]);
  const [showAll, setShowAll] = useState(false);
  const [favourites, setFavourites] = useState<ReadonlySet<string>>(new Set());
  const main = useMemo(() => mainCinemas(cinemas, favourites), [cinemas, favourites]);
  const shown = showAll ? cinemas : main;
  const [status, setStatus] = useState<Status>('idle');
  const [moved, setMoved] = useState(false);
  const [query, setQuery] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const offline = useOffline();
  const [focus, setFocus] = useState<[number, number] | null>(null);

  useEffect(() => {
    favouriteCinemas(createClient()).then((list) => {
      setSaved(list);
      setFavourites(new Set(list.map((c) => c.id)));
    });
  }, []);

  const search = useCallback(async (lat: number, lon: number, fly = true) => {
    setStatus('loading');
    setMoved(false);
    // ~1 km is plenty for "cinemas near me", and it makes the cache hit.
    lat = +lat.toFixed(2);
    lon = +lon.toFixed(2);
    localStorage.setItem(LAST_KEY, JSON.stringify([lat, lon]));
    if (fly) setFocus([lon, lat]);
    // Where cinemas are barely changes: keep each area on the device for two
    // weeks, so reopening the app costs no API call at all. Showtimes are not
    // part of this list and are always fetched fresh on the cinema page.
    const cacheKey = `fa:cinemas:area:${lat}_${lon}`;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null');
      // Offline, an old list beats none.
      if (cached?.cinemas.length && (isOffline() || (cached.v === AREA_VERSION && Date.now() - cached.at < AREA_TTL_MS))) {
        setCinemas(cached.cinemas);
        return setStatus('done');
      }
    } catch {}
    try {
      const res = await fetch(`/api/cinemas?lat=${lat}&lon=${lon}`);
      const { cinemas: found } = (await res.json()) as { cinemas: Cinema[] };
      setCinemas(found);
      setStatus(res.ok ? 'done' : 'error');
      if (res.ok && found.length) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ v: AREA_VERSION, at: Date.now(), cinemas: found }));
        } catch {}
      }
    } catch {
      setStatus('error');
    }
  }, []);

  // Map, once a connection is there. Without it, or a token, the list works on its own.
  useEffect(() => {
    if (!TOKEN || offline || !mapEl.current) return;
    let cancelled = false;
    import('mapbox-gl').then(({ default: mapboxgl }) => {
      if (cancelled || !mapEl.current) return;
      mapboxgl.accessToken = TOKEN;
      const m = new mapboxgl.Map({
        container: mapEl.current,
        style: 'mapbox://styles/mapbox/dark-v11',
        center: EUROPE,
        zoom: 3.6,
        attributionControl: true,
      });
      m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
      // Only a pan/zoom by the user offers "search this area", not our flyTo.
      m.on('moveend', (e) => {
        if ((e as { originalEvent?: unknown }).originalEvent) setMoved(true);
      });
      m.on('load', () => setMapReady(true));
      map.current = m;
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      setMapReady(false);
    };
  }, [offline]);

  // Pick up where the user left off, without asking for location again.
  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
      if (Array.isArray(last)) search(last[0], last[1]);
    } catch {}
  }, [search]);

  // The map may load after the first search: both effects wait for it.
  useEffect(() => {
    if (mapReady && focus) map.current?.flyTo({ center: focus, zoom: 12, essential: true });
  }, [mapReady, focus]);

  // Markers follow the list.
  useEffect(() => {
    if (!mapReady || !map.current) return;
    markers.current.forEach((mk) => mk.remove());
    import('mapbox-gl').then(({ default: mapboxgl }) => {
      markers.current = shown.map((c) => {
        const el = document.createElement('a');
        el.href = `/cinemas/${c.id}`;
        el.className = favourites.has(c.id) ? 'cinema-pin cinema-pin-favourite' : 'cinema-pin';
        el.setAttribute('aria-label', c.name);
        el.title = c.name;
        return new mapboxgl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map.current!);
      });
    });
  }, [shown, favourites, mapReady]);

  function locate() {
    if (!navigator.geolocation) return setStatus('denied');
    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => search(p.coords.latitude, p.coords.longitude),
      () => setStatus('denied'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 }
    );
  }

  async function searchPlace(e: React.FormEvent) {
    e.preventDefault();
    if (!TOKEN || !query.trim()) return;
    setStatus('loading');
    const url = `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(query)}&types=place,locality,postcode,neighborhood&limit=1&access_token=${TOKEN}`;
    try {
      const geo = await (await fetch(url)).json();
      const [lon, lat] = geo.features?.[0]?.geometry?.coordinates ?? [];
      if (lat == null) return setStatus('error');
      search(lat, lon);
    } catch {
      setStatus('error');
    }
  }

  function searchHere() {
    const c = map.current?.getCenter();
    if (c) search(c.lat, c.lng, false);
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-50">Cinemas</h1>
        <p className="text-sm text-stone-400">Cinemas around you, anywhere in Europe.</p>
      </header>

      <div className="flex flex-col sm:flex-row gap-2">
        <Button onClick={locate} disabled={status === 'locating'} className="sm:w-auto">
          <LocateFixed />
          {status === 'locating' ? 'Finding you…' : 'Use my location'}
        </Button>
        {TOKEN && (
          <form onSubmit={searchPlace} className="flex flex-1 gap-2">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Or type a city or postcode"
              aria-label="City or postcode"
            />
            <Button type="submit" variant="secondary" size="icon" aria-label="Search">
              <Search />
            </Button>
          </form>
        )}
      </div>

      {status === 'denied' && (
        <p className="text-sm text-amber-300/90">
          Location is off for this site. Type a city instead, or allow location in your browser settings.
        </p>
      )}
      {offline ? (
        <p className="text-sm text-stone-300">
          {status === 'done'
            ? 'You are offline: these are the cinemas from your last search. The map and new searches need a connection.'
            : 'You are offline, and there is no saved list for this place. Search again once you are connected.'}
        </p>
      ) : (
        status === 'error' && <p className="text-sm text-red-300">Couldn&apos;t load cinemas. Try again in a moment.</p>
      )}

      {TOKEN && (
        <div className={offline ? 'hidden' : 'relative overflow-hidden rounded-[var(--radius-lg,14px)] border border-stone-800'}>
          <div ref={mapEl} className="h-[42vh] min-h-72 w-full" />
          <AnimatePresence>
            {moved && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="absolute top-3 left-1/2 -translate-x-1/2"
              >
                <Button size="sm" onClick={searchHere} className="shadow-lg">
                  <Search /> Search this area
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {status === 'loading' && <p className="text-sm text-stone-500">Looking for cinemas…</p>}
      {status === 'done' && cinemas.length === 0 && (
        <p className="text-sm text-stone-400">No cinemas within 15 km. Try a nearby city.</p>
      )}

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {shown.map((c, i) => (
          <motion.li
            key={c.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: Math.min(i, 12) * 0.025, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center rounded-[var(--radius-md)] border border-stone-800 bg-stone-900/40 pr-1 hover:border-stone-600 hover:bg-stone-900 transition-colors"
          >
            <Link href={`/cinemas/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-2.5 pr-1">
              <CinemaPhoto cinema={c} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-stone-100">{c.name}</span>
                <span className="block truncate text-xs text-stone-400">
                  {c.address || 'Address not listed'}
                </span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-stone-400 inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" /> {km(c.distance)}
              </span>
            </Link>
            <FavouriteCinemaButton
              compact
              cinema={c}
              initial={favourites.has(c.id)}
              onSaved={(on) =>
                setFavourites((prev) => new Set(on ? [...prev, c.id] : [...prev].filter((id) => id !== c.id)))
              }
            />
          </motion.li>
        ))}
      </ul>

      {cinemas.length > main.length && (
        <Button variant="secondary" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
          {showAll ? 'Show main cinemas only' : `Show ${cinemas.length - main.length} smaller or occasional cinemas`}
        </Button>
      )}

      <p className="text-xs text-stone-500">
        Cinema data © OpenStreetMap contributors. Photos from Wikimedia Commons, credited on each cinema’s page. Your location is used for this search only and is not stored.
      </p>
    </div>
  );
}
