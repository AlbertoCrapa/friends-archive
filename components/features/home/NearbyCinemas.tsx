'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, MapPin } from 'lucide-react';
import type { Cinema } from '@/lib/cinemas';
import { mainCinemas, withFavourites } from '@/lib/cinemaRank';
import { favouriteCinemas } from '@/lib/favouriteCinemas';
import { createClient } from '@/lib/supabase/client';
import { CinemaCard } from '@/components/features/cinemas/CinemaCard';
import { cachedCinemas } from '@/components/features/cinemas/CinemaShowtimes';

/**
 * The last area searched on /cinemas, straight from the device cache — Home
 * never asks for location and never calls a cinema API for this. Your
 * favourites come first, wherever they are.
 */
export function NearbyCinemas() {
  const [cinemas, setCinemas] = useState<Cinema[] | null>(null);

  const [favourites, setFavourites] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    // Drawn once, favourites included: a card added in front of a snapping row
    // later would sit scrolled out of view.
    favouriteCinemas(createClient()).then((mine) => {
      const ids = new Set(mine.map((c) => c.id));
      setFavourites(ids);
      setCinemas(mainCinemas(withFavourites(cachedCinemas(), mine), ids).slice(0, 8));
    });
  }, []);

  if (cinemas === null) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold tracking-tight text-stone-50">Cinemas near you</h2>
        <Link href="/cinemas" className="inline-flex min-h-11 items-center gap-0.5 text-sm text-stone-400 hover:text-stone-100">
          Map <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
      {cinemas.length === 0 ? (
        <Link
          href="/cinemas"
          className="flex items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-stone-700 p-4 text-sm text-stone-300 hover:border-stone-500"
        >
          <MapPin className="h-4 w-4 text-[#4fadff]" />
          Find the cinemas around you and what they’re showing
        </Link>
      ) : (
        <ul className="-mx-6 flex snap-x snap-mandatory gap-3 swipe-row overflow-x-auto overflow-y-hidden scroll-px-6 px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {cinemas.map((c) => (
            <li key={c.id} className="w-64 shrink-0 snap-start">
              <CinemaCard cinema={c} favourite={favourites.has(c.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
