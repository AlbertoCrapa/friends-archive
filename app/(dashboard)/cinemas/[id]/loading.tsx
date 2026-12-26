'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import { BackToCinemas, CinemaTop, FactsSkeleton, ShowtimesSkeleton } from '@/components/features/cinemas/CinemaTop';
import { RailSkeleton } from '@/components/features/home/RailSkeleton';
import { cachedCinemas } from '@/components/features/cinemas/CinemaShowtimes';
import { Skeleton } from '@/components/ui/skeleton';
import { samePlace } from '@/lib/cinemaRank';

const never = () => () => {};

/** You usually come from a list: its name, address and place are on the device already, so show them at once. */
export default function LoadingCinema() {
  const { id } = useParams<{ id: string }>();
  const onDevice = useSyncExternalStore(never, () => true, () => false);
  const cinema = useMemo(() => {
    if (!onDevice || !id) return undefined;
    const [lat, lon] = id.split('_').map(Number);
    const known = cachedCinemas();
    return known.find((c) => c.id === id) ?? known.find((c) => samePlace(c, { lat, lon }));
  }, [onDevice, id]);

  return (
    <div aria-busy className="mx-auto max-w-3xl space-y-6">
      <BackToCinemas />
      {cinema ? <CinemaTop cinema={cinema} /> : <Skeleton className="h-72 w-full sm:h-96" />}
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-10 w-32" />
      </div>
      {/* No programme to wait for: do not promise one. */}
      {(!cinema || cinema.webticId) && (
        <>
          <FactsSkeleton />
          <RailSkeleton variant="feature" />
          <ShowtimesSkeleton />
        </>
      )}
    </div>
  );
}
