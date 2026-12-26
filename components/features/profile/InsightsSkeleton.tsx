import { Skeleton } from '@/components/ui/skeleton';

export const InsightsSkeleton = () => (
  <>
    {[0, 1].map((i) => (
      <div key={i} aria-hidden className="space-y-3">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-32 w-full" />
      </div>
    ))}
  </>
);
