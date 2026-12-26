'use client';

// "In cinemas near you" for one film: which nearby cinemas show it, on which
// days and at what time, each time a link to the seat picker for that show.
// Used by both sheets (Home's title sheet and a group's item sheet).
//
// Costs nothing until it is useful: the cinemas come from the device cache the
// /cinemas page filled plus your favourites (which lead, near or not), the programmes are one server-cached call, and the map
// only loads when asked for — a Mapbox map load is the metered unit, so it is
// never spent on a sheet someone opens to read the synopsis.

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Clapperboard, Heart, Map as MapIcon, MapPin } from 'lucide-react';
import type { Map as MapboxMap } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { Cinema, Film } from '@/lib/cinemas';
import { mainCinemas, withFavourites } from '@/lib/cinemaRank';
import { favouriteCinemas } from '@/lib/favouriteCinemas';
import { useOffline } from '@/lib/offline';
import { createClient } from '@/lib/supabase/client';

const EASE = [0.22, 1, 0.36, 1] as const;
const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

/** "Is this film plausibly still in cinemas?" — a free check before asking for showtimes. */
export const maybeInCinemas = (type: string, year: number | null | undefined) =>
  type === 'movie' && !!year && year >= new Date().getFullYear() - 1;

/** Nearby cinemas the phone already knows (device cache from /cinemas). */
export function cachedCinemas(): Cinema[] {
  try {
    const last = JSON.parse(localStorage.getItem('fa:cinemas:last') ?? 'null');
    const area = Array.isArray(last) && JSON.parse(localStorage.getItem(`fa:cinemas:area:${last[0]}_${last[1]}`) ?? 'null');
    return (area?.cinemas ?? []) as Cinema[];
  } catch {
    return [];
  }
}

/**
 * Created once per sheet, on the first "Map" tap: every `new Map()` is a
 * billed Mapbox load, so hiding only hides it and a new day only moves pins.
 */
function MiniMap({ cinemas, favourites, visible }: { cinemas: Cinema[]; favourites: ReadonlySet<string>; visible: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const lib = useRef<typeof import('mapbox-gl').default | null>(null);
  const markers = useRef<import('mapbox-gl').Marker[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!TOKEN || !el.current) return;
    let cancelled = false;
    import('mapbox-gl').then(({ default: mapboxgl }) => {
      if (cancelled || !el.current) return;
      mapboxgl.accessToken = TOKEN;
      lib.current = mapboxgl;
      map.current = new mapboxgl.Map({ container: el.current, style: 'mapbox://styles/mapbox/dark-v11', center: [9.19, 45.46], zoom: 11 });
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  const ids = cinemas.map((c) => c.id).join();
  useEffect(() => {
    const m = map.current;
    const mapboxgl = lib.current;
    if (!ready || !m || !mapboxgl || cinemas.length === 0) return;
    markers.current.forEach((mk) => mk.remove());
    const bounds = new mapboxgl.LngLatBounds();
    markers.current = cinemas.map((c) => {
      const a = document.createElement('a');
      a.href = `/cinemas/${c.id}`;
      a.className = favourites.has(c.id) ? 'cinema-pin cinema-pin-favourite' : 'cinema-pin';
      a.title = c.name;
      a.setAttribute('aria-label', c.name);
      bounds.extend([c.lon, c.lat]);
      return new mapboxgl.Marker({ element: a }).setLngLat([c.lon, c.lat]).addTo(m);
    });
    m.fitBounds(bounds, { padding: 40, maxZoom: 14, duration: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ids]);

  // Hidden maps measure 0×0; resize when shown again (no new load).
  useEffect(() => {
    if (visible) map.current?.resize();
  }, [visible]);

  return <div ref={el} className="h-56 w-full overflow-hidden rounded-[var(--radius-md)] border border-stone-800" />;
}

export function CinemaShowtimes({ title, quiet = false }: { title: string; /** Render nothing unless the film is actually on nearby. */ quiet?: boolean }) {
  const [state, setState] = useState<'loading' | 'no-area' | 'done'>('loading');
  const [rows, setRows] = useState<Array<{ cinema: Cinema; film: Film }>>([]);
  const [favourites, setFavourites] = useState<ReadonlySet<string>>(new Set());
  const [day, setDay] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [mapOpened, setMapOpened] = useState(false);
  const offline = useOffline();

  useEffect(() => {
    let live = true;
    (async () => {
      const mine = await favouriteCinemas(createClient());
      if (!live) return;
      const ids = new Set(mine.map((c) => c.id));
      const all = withFavourites(cachedCinemas(), mine);
      const asked = mainCinemas(all.filter((c) => c.webticId), ids).slice(0, 8);
      setFavourites(ids);
      if (asked.length === 0) return setState(all.length ? 'done' : 'no-area');
      const res = await fetch(`/api/showtimes?webtic=${asked.map((c) => c.webticId).join(',')}&title=${encodeURIComponent(title)}`);
      const { cinemas }: { cinemas: Array<{ webticId: number; film: Film }> } = res.ok ? await res.json() : { cinemas: [] };
      if (!live) return;
      setRows(cinemas.map((c) => ({ cinema: asked.find((n) => n.webticId === c.webticId)!, film: c.film })));
      setState('done');
    })().catch(() => live && setState('done'));
    return () => {
      live = false;
    };
  }, [title]);

  const now = Date.now();
  const days = useMemo(
    () => [...new Set(rows.flatMap((r) => r.film.shows.filter((s) => new Date(s.start).getTime() > now).map((s) => s.start.slice(0, 10))))].sort(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows]
  );
  // On at one of your cinemas: say so, and open on the first day it is.
  const mine = rows
    .filter((r) => favourites.has(r.cinema.id))
    .flatMap((r) => r.film.shows.filter((s) => new Date(s.start).getTime() > now).map((s) => ({ name: r.cinema.name, start: s.start })))
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  const active = day && days.includes(day) ? day : mine?.start.slice(0, 10) ?? days[0];
  const showing = rows.filter((r) => r.film.shows.some((s) => s.start.startsWith(active ?? '') && new Date(s.start).getTime() > now));

  if (quiet && days.length === 0) return null;

  return (
    <section className="mt-8 overflow-hidden rounded-[var(--radius-lg,14px)] border border-[#4fadff]/20 bg-gradient-to-b from-[#4fadff]/[0.07] to-transparent">
      <header className="flex items-center justify-between gap-3 px-4 pt-4">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-stone-50">
          <Clapperboard className="h-4 w-4 text-[#4fadff]" /> In cinemas near you
        </h3>
        {TOKEN && !offline && showing.length > 0 && (
          <button
            onClick={() => {
              setMapOpened(true);
              setShowMap((v) => !v);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-stone-700 px-3 text-xs text-stone-300 hover:border-stone-500 hover:text-stone-50"
          >
            <MapIcon className="h-3.5 w-3.5" /> {showMap ? 'Hide map' : 'Map'}
          </button>
        )}
      </header>

      <div className="space-y-4 p-4">
        {state === 'loading' && <p className="text-[13px] text-stone-500">Looking at nearby programmes…</p>}
        {state === 'no-area' && (
          <Link href="/cinemas" className="flex items-center gap-2 rounded-[var(--radius-md)] border border-dashed border-stone-700 p-3 text-[13px] text-stone-300 hover:border-stone-500">
            <MapPin className="h-4 w-4 text-[#4fadff]" /> Find your cinemas once, and showtimes appear here
          </Link>
        )}
        {state === 'done' && days.length === 0 && (
          <p className="text-[13px] text-stone-500">
            {offline ? 'You are offline, and these showtimes were not saved. They need a connection.' : 'Not showing in the cinemas near you that list their programme online.'}
          </p>
        )}

        {mine && (
          <p className="flex items-start gap-2 text-[13.5px] text-stone-100">
            <Heart className="mt-0.5 h-4 w-4 shrink-0 fill-rose-500 text-rose-500" />
            <span>
              On at your favourite, <strong className="font-semibold">{mine.name}</strong>. Next show{' '}
              {new Date(mine.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })},{' '}
              {mine.start.slice(11, 16)}.
            </span>
          </p>
        )}

        {days.length > 0 && (
          <>
            <div role="tablist" aria-label="Day" className="-mx-1 flex gap-1.5 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none]">
              {days.map((d) => {
                const date = new Date(`${d}T12:00:00`);
                return (
                  <button
                    key={d}
                    role="tab"
                    aria-selected={d === active}
                    onClick={() => setDay(d)}
                    className="relative flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-[var(--radius-md)] border border-stone-800 text-stone-300 aria-selected:border-transparent aria-selected:text-stone-900"
                  >
                    {d === active && <motion.span layoutId={`day-${title}`} transition={{ duration: 0.3, ease: EASE }} className="absolute inset-0 rounded-[var(--radius-md)] bg-stone-50" />}
                    <span className="relative text-base font-semibold leading-none">{date.getDate()}</span>
                    <span className="relative mt-1 text-[10px] uppercase">{date.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
                  </button>
                );
              })}
            </div>

            {mapOpened && (
              <motion.div initial={false} animate={showMap ? { height: 'auto', opacity: 1 } : { height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden" onAnimationComplete={() => showMap && window.dispatchEvent(new Event('resize'))}>
                <MiniMap cinemas={showing.map((r) => r.cinema)} favourites={favourites} visible={showMap} />
              </motion.div>
            )}

            <ul className="space-y-4">
              {showing.map(({ cinema, film }) => (
                <li key={cinema.id} className="space-y-2">
                  <Link href={`/cinemas/${cinema.id}`} className="flex items-baseline justify-between gap-2 text-[13.5px] text-stone-100 hover:text-white">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium">
                      <span className="truncate">{cinema.name}</span>
                      {favourites.has(cinema.id) && <Heart aria-label="Favourite" className="h-3 w-3 shrink-0 self-center fill-rose-500 text-rose-500" />}
                    </span>
                    {cinema.distance != null && <span className="shrink-0 text-xs text-stone-500">{(cinema.distance / 1000).toFixed(1)} km</span>}
                  </Link>
                  <div className="flex flex-wrap gap-1.5">
                    {film.shows
                      .filter((s) => s.start.startsWith(active ?? '') && new Date(s.start).getTime() > now)
                      .map((s) => (
                        <a
                          key={s.performanceId}
                          href={s.buyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 flex-col justify-center rounded-[var(--radius-sm)] border border-stone-700 bg-stone-950/40 px-3 text-center transition-colors hover:border-[#4fadff] hover:bg-[#4fadff]/10"
                        >
                          <span className="text-sm font-semibold tabular-nums text-stone-50">{s.start.slice(11, 16)}</span>
                          {s.screen && <span className="text-[10px] text-stone-400">{s.screen}</span>}
                        </a>
                      ))}
                  </div>
                  {film.tags.length > 0 && <p className="text-[11px] text-stone-500">{film.tags.join(' · ')}</p>}
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-stone-500">Times and tickets from WebTic. Buying asks you to sign in to WebTic.</p>
          </>
        )}
      </div>
    </section>
  );
}
