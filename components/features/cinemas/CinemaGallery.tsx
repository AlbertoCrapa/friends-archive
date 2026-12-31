'use client';

import { useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CinemaPicture } from '@/lib/cinemaPhotos';

const SIZE = 'h-72 w-full sm:h-96';

/**
 * The top of a cinema's page: its photos, swiped one at a time, or the map when
 * there are none. `children` (name, address) stay on top while the photos move.
 */
export function CinemaGallery({ name, photos, map, children }: { name: string; photos: CinemaPicture[]; map: string | null; children: ReactNode }) {
  const row = useRef<HTMLUListElement>(null);
  const [gone, setGone] = useState<readonly string[]>([]);
  const [at, setAt] = useState(0);
  const shown = photos.filter((p) => !gone.includes(p.src));
  const drop = (src: string) => setGone((g) => (g.includes(src) ? g : [...g, src]));
  const go = (i: number) => row.current?.scrollTo({ left: i * row.current.clientWidth, behavior: 'smooth' });

  return (
    <section aria-label={`Photos of ${name}`} className="group relative overflow-hidden rounded-[var(--radius-lg,14px)] border border-stone-800 bg-stone-900">
      {shown.length > 0 ? (
        <ul
          ref={row}
          tabIndex={shown.length > 1 ? 0 : undefined}
          onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          className="swipe-row flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-stone-50/70 [&::-webkit-scrollbar]:hidden"
        >
          {shown.map((p, i) => (
            <li key={p.src} className="relative w-full shrink-0 snap-center snap-always">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.src}
                alt={`${name}, photo ${i + 1} of ${shown.length}`}
                loading={i === 0 ? 'eager' : 'lazy'}
                referrerPolicy="no-referrer"
                // The first one can fail before React listens; the lazy ones load after.
                ref={i === 0 ? (el) => { if (el?.complete && el.naturalWidth < 400) drop(p.src); } : undefined}
                onError={() => drop(p.src)}
                // A thumbnail stretched to the full width looks worse than one photo less.
                onLoad={(e) => e.currentTarget.naturalWidth < 400 && drop(p.src)}
                className={`${SIZE} object-cover`}
              />
              <a
                href={p.page}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute left-2 top-2 max-w-[70%] truncate rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-stone-200 backdrop-blur hover:text-white"
              >
                Photo: {p.credit}
              </a>
            </li>
          ))}
        </ul>
      ) : map ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={map} alt={`Map of ${name}`} className={`${SIZE} object-cover`} />
      ) : (
        <div className="h-40" />
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0b0b0f] via-[#0b0b0f]/70 to-transparent p-5 pt-16">{children}</div>

      {shown.length > 1 && (
        <>
          <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2.5 py-1 text-[11px] tabular-nums text-stone-200 backdrop-blur">
            {Math.min(at, shown.length - 1) + 1} / {shown.length}
          </span>
          {([-1, 1] as const).map((dir) => (
            <button
              key={dir}
              onClick={() => go((at + dir + shown.length) % shown.length)}
              aria-label={dir < 0 ? 'Previous photo' : 'Next photo'}
              className={`absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-stone-100 backdrop-blur transition-colors hover:bg-black/80 sm:grid ${dir < 0 ? 'left-2' : 'right-2'}`}
            >
              {dir < 0 ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
            </button>
          ))}
        </>
      )}
    </section>
  );
}
