import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { loadDispatch } from '@/lib/dispatch';
import { LeadStory, WireRow } from './Story';

const ROWS = 5;

/** Home's front page: the lead, then what concerns your groups, then the latest. */
export async function HomeNews() {
  const edition = await loadDispatch();
  if (!edition?.lead) return null;
  const { stories, lead, now } = edition;
  const rest = stories.filter((s) => s.url !== lead.url && s.kind !== 'feature');
  // One story per title: five on the same finale is not a front page.
  const told = new Set([lead.related?.href]);
  const yours = rest.filter((s) => s.related && !told.has(s.related.href) && told.add(s.related.href)).slice(0, 3);
  const rows = [...yours, ...rest.filter((s) => !yours.includes(s) && !s.related && s.kind !== 'review')].slice(0, ROWS);

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight text-stone-50">News</h2>
        <Link href="/news" className="-my-2 inline-flex min-h-11 items-center gap-1 text-sm text-stone-300 hover:text-stone-50">
          All news <ChevronRight aria-hidden className="h-4 w-4" />
        </Link>
      </div>
      <div className="grid gap-x-10 gap-y-2 lg:grid-cols-[1.15fr_1fr]">
        <LeadStory story={lead} now={now} />
        <div className="divide-y divide-stone-800/80 lg:-mt-3.5">
          {rows.map((s) => <WireRow key={s.url} story={s} now={now} photo={false} dated />)}
        </div>
      </div>
    </section>
  );
}

export function HomeNewsSkeleton() {
  return (
    <section className="space-y-3" aria-hidden>
      <Skeleton className="h-7 w-20" />
      <div className="grid gap-10 lg:grid-cols-[1.15fr_1fr]">
        <Skeleton className="aspect-video w-full" />
        <div className="space-y-5">
          {Array.from({ length: ROWS }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      </div>
    </section>
  );
}
