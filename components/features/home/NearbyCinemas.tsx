'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Film, MapPin } from 'lucide-react';
import type { Cinema } from '@/lib/cinemas';

/**
 * The last area searched on /cinemas, straight from the device cache — Home
 * never asks for location and never calls an API for this.
 */
export function NearbyCinemas() {
  const [cinemas, setCinemas] = useState<Cinema[] | null>(null);

  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem('fa:cinemas:last') ?? 'null');
      const area = Array.isArray(last) && JSON.parse(localStorage.getItem(`fa:cinemas:area:${last[0]}_${last[1]}`) ?? 'null');
      setCinemas(area?.cinemas?.slice(0, 8) ?? []);
    } catch {
      setCinemas([]);
    }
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
        <ul className="-mx-6 flex snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden scroll-px-6 px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {cinemas.map((c) => (
            <li key={c.id} className="w-64 shrink-0 snap-start">
              <Link
                href={`/cinemas/${c.id}`}
                className="group flex h-full items-center gap-3 rounded-[var(--radius-lg,14px)] border border-white/[0.07] bg-stone-900/60 p-2.5 transition-colors hover:border-white/15 hover:bg-stone-900"
              >
                <span
                  className={`relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[10px] ${
                    c.webticId ? 'bg-gradient-to-br from-[#4fadff] to-[#2585f2] text-white' : 'bg-stone-800 text-stone-400'
                  }`}
                >
                  {c.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <Film className="h-5 w-5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-stone-100">{c.name}</span>
                  <span className="block truncate text-xs text-stone-500">{c.address?.split(',')[0] ?? ''}</span>
                  <span className="mt-1 flex items-center gap-1.5 text-[11px]">
                    {c.distance != null && (
                      <span className="inline-flex items-center gap-0.5 text-stone-400">
                        <MapPin className="h-3 w-3" />
                        {c.distance < 1000 ? `${c.distance} m` : `${(c.distance / 1000).toFixed(1)} km`}
                      </span>
                    )}
                    {c.webticId && <span className="rounded-full bg-[#4fadff]/15 px-1.5 py-px font-medium text-[#8ccaff]">Showtimes</span>}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
