'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { isOffline } from '@/lib/offline';
import { pagesAreStale, refreshAsked, refreshLanded } from '@/lib/freshness';

/**
 * The other half of keeping pages on the device: after you change something,
 * the next page you go to shows at once and is then brought up to date, and
 * every other kept page is dropped. `renderedAt` is stamped by the layout, so a
 * new one means a refresh has arrived.
 */
export function RouteFreshness({ renderedAt }: { renderedAt: number }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => refreshLanded(), [renderedAt]);

  useEffect(() => {
    if (!pagesAreStale() || isOffline()) return;
    refreshAsked();
    router.refresh();
  }, [pathname, router]);

  return null;
}
