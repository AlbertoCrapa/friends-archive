import { Star } from 'lucide-react';

/** One member's rating at a glance: a star and its number. Trying it on is PeekRating's job. */
export function RatingMark({ value, label }: { value: number; label: string }) {
  return (
    <span
      role="img"
      aria-label={`${label} ${value} of 5`}
      className="inline-flex shrink-0 items-center gap-1 font-semibold tabular-nums text-stone-100"
    >
      <Star className="h-3 w-3 fill-[var(--color-accent)] text-[var(--color-accent)]" aria-hidden />
      {value}
    </span>
  );
}
