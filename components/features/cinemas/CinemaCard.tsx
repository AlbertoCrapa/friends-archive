import Link from 'next/link';
import { Heart, MapPin } from 'lucide-react';
import type { Cinema } from '@/lib/cinemas';
import { CinemaPhoto } from './CinemaPhoto';

/** One cinema in a scrolling row (Home, and "nearby" on a cinema's page). */
export function CinemaCard({ cinema: c, favourite = false }: { cinema: Cinema; favourite?: boolean }) {
  return (
    <Link
      href={`/cinemas/${c.id}`}
      className="group flex h-full items-center gap-3 rounded-[var(--radius-lg,14px)] border border-white/[0.07] bg-stone-900/60 p-2.5 transition-colors hover:border-white/15 hover:bg-stone-900"
    >
      <CinemaPhoto cinema={c} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-stone-100">
          <span className="truncate">{c.name}</span>
          {favourite && <Heart aria-label="Favourite" className="h-3 w-3 shrink-0 fill-rose-500 text-rose-500" />}
        </span>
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
  );
}
