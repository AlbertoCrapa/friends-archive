import { Skeleton } from '@/components/ui/skeleton';

/**
 * How a rail looks — each kind of list gets its own shape, so Home reads as
 * sections rather than one long shelf:
 *   feature  big landscape stills (in cinemas now)
 *   poster   classic posters (streaming, recommendations)
 *   ranked   posters with a big rank number (what everyone watches)
 *   wide     landscape key art (games)
 *   book     smaller covers with a spine shadow (books)
 */
export type RailVariant = 'feature' | 'poster' | 'ranked' | 'wide' | 'book';

export const CARD_W: Record<RailVariant, string> = {
  feature: 'w-[82vw] max-w-[26rem]',
  poster: 'w-32 sm:w-36',
  ranked: 'w-40 sm:w-44',
  wide: 'w-72 sm:w-80',
  book: 'w-24 sm:w-28',
};

/** A rail on its way, the size it will be: what is under it stays where it is. */
export function RailSkeleton({ variant = 'poster', title }: { variant?: RailVariant; title?: string }) {
  const landscape = variant === 'feature' || variant === 'wide';
  return (
    <section aria-busy className="space-y-3">
      {title ? <h2 className="text-xl font-semibold tracking-tight text-stone-50">{title}</h2> : <Skeleton className="h-7 w-48" />}
      <div className="-mx-6 flex gap-3 overflow-hidden px-6 pb-2">
        {Array.from({ length: landscape ? 4 : 8 }, (_, i) => (
          <div key={i} className={`shrink-0 ${CARD_W[variant]}`}>
            <Skeleton className={landscape ? 'aspect-video rounded-[var(--radius-lg,14px)]' : `aspect-[2/3] ${variant === 'ranked' ? 'ml-9 sm:ml-10' : ''}`} />
            {!landscape && <Skeleton className={`mt-2 h-9 ${variant === 'ranked' ? 'ml-9 sm:ml-10' : ''}`} />}
          </div>
        ))}
      </div>
    </section>
  );
}
