'use client';

import { usePathname } from 'next/navigation';
import { RailSkeleton } from '@/components/features/home/RailSkeleton';
import { BackButton } from '@/components/ui/back-button';
import { Skeleton } from '@/components/ui/skeleton';
import { peekAt } from '@/lib/peek';

/** The face and name you pressed, in the place the page will have them. */
export default function LoadingPerson() {
  const known = peekAt(usePathname());
  return (
    <div aria-busy className="space-y-10">
      <div className="relative -mx-6 -mt-8 flex items-end gap-5 px-6 pb-6 pt-28 sm:pt-40">
        <BackButton className="absolute left-6 top-4 z-10" />
        {known?.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={known.image} alt="" className="h-36 w-28 shrink-0 rounded-[var(--radius-lg,14px)] border border-white/10 object-cover shadow-2xl sm:h-52 sm:w-40" />
        ) : (
          <Skeleton className="h-36 w-28 shrink-0 rounded-[var(--radius-lg,14px)] sm:h-52 sm:w-40" />
        )}
        <div className="min-w-0 flex-1 space-y-2 pb-1">
          <Skeleton className="h-5 w-16 rounded-full" />
          {known ? <h1 className="text-3xl font-semibold leading-tight tracking-tight text-stone-50 sm:text-5xl">{known.title}</h1> : <Skeleton className="h-9 w-3/4 max-w-xs" />}
          <Skeleton className="h-4 w-4/5 max-w-sm" />
          <Skeleton className="h-10 w-28" />
        </div>
      </div>
      <Skeleton className="h-24 max-w-3xl" />
      <RailSkeleton variant="wide" />
    </div>
  );
}
