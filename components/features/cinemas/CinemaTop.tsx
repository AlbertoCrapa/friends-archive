import Link from 'next/link';
import { ArrowLeft, MapPin } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import type { Cinema } from '@/lib/cinemas';
import type { CinemaPicture } from '@/lib/cinemaPhotos';
import { CinemaGallery } from './CinemaGallery';
import { CinemaPhoto } from './CinemaPhoto';

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

export const staticMap = ({ lat, lon }: Pick<Cinema, 'lat' | 'lon'>) =>
  TOKEN
    ? `https://api.mapbox.com/styles/v1/mapbox/dark-v11/static/pin-l+4fadff(${lon},${lat})/${lon},${lat},15,0/640x280@2x?access_token=${TOKEN}`
    : null;

export const BackToCinemas = () => (
  <Link href="/cinemas" className="inline-flex items-center gap-1.5 text-sm text-stone-400 hover:text-stone-100">
    <ArrowLeft className="h-4 w-4" /> Cinemas
  </Link>
);

/** Photos (or the map) with the name on top. The same while loading and after, so nothing jumps. */
export function CinemaTop({ cinema, photos = [] }: { cinema: Cinema; photos?: CinemaPicture[] }) {
  return (
    <CinemaGallery name={cinema.name} photos={photos} map={staticMap(cinema)}>
      <div className="flex items-end gap-3">
        <CinemaPhoto cinema={{ ...cinema, image: null }} />
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stone-50">{cinema.name}</h1>
          {cinema.address && (
            <p className="mt-1 flex items-start gap-1.5 text-sm text-stone-300">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {cinema.address}
            </p>
          )}
        </div>
      </div>
    </CinemaGallery>
  );
}

export const FactsSkeleton = () => (
  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
    {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[74px]" />)}
  </div>
);

export const ShowtimesSkeleton = () => (
  <div role="status" aria-label="Loading showtimes" className="space-y-3">
    <Skeleton className="h-7 w-32" />
    <Skeleton className="h-11 w-full max-w-sm" />
    {[0, 1, 2].map((i) => <Skeleton key={i} className="h-32" />)}
  </div>
);
