'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { isOffline } from '@/lib/offline';
import { cameBack } from '@/lib/cameBack';
import { pagesAreStale, refreshAsked, refreshLanded } from '@/lib/freshness';

/** Side trips: you go there from a sheet and come straight back. */
const SIDE_TRIP = /^\/(people|cinemas)\/./;

/**
 * The other half of keeping pages on the device: after you change something,
 * the next page you go to shows at once and is then brought up to date, and
 * every other kept page is dropped. `renderedAt` is stamped by the layout, so a
 * new one means a refresh has arrived.
 *
 * A refresh drops the page behind too, so it waits while you are on a side trip:
 * otherwise Back would load the whole group again.
 */
export function RouteFreshness({ renderedAt }: { renderedAt: number }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => refreshLanded(), [renderedAt]);

  useEffect(() => {
    if (!pagesAreStale() || isOffline() || (SIDE_TRIP.test(pathname) && !cameBack())) return;
    refreshAsked();
    router.refresh();
  }, [pathname, router]);

  return null;
}
