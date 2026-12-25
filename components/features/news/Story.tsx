// The three sizes a story comes in. No state, so Home renders them on the server.

import Link from 'next/link';
import { Archive, UserRound } from 'lucide-react';
import type { Story } from '@/lib/news';

// Each section wears its media type's colour, the same one it has in the archive.
const HUE = { Film: 'var(--chart-movie)', TV: 'var(--chart-tv_series)', Games: 'var(--chart-video_game)', Books: 'var(--chart-book)' } as const;
const KIND = { news: null, trailer: 'Trailer', review: 'Review', feature: 'Feature' } as const;

// One fixed zone and locale: the server and the phone must print the same text.
const ZONE = { timeZone: 'Europe/Rome' } as const;
const day = (t: number | string) => new Date(t).toLocaleDateString('en-CA', ZONE);
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { ...ZONE, hour: '2-digit', minute: '2-digit' });
export function dayLabel(iso: string, now: number): string {
  if (day(iso) === day(now)) return 'Today';
  if (day(iso) === day(now - 86_400_000)) return 'Yesterday';
  return new Date(iso).toLocaleDateString('en-GB', { ...ZONE, weekday: 'long', day: 'numeric', month: 'long' });
}

const LINK = 'rounded-[var(--radius-sm)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70';

function Meta({ story, when }: { story: Story; when?: string }) {
  const kind = KIND[story.kind];
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-400">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: HUE[story.section] }} />
        {story.section}
      </span>
      {kind && <span className="text-stone-200">{kind}</span>}
      <span>{story.source}</span>
      {story.also.map((a) => (
        <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className={`relative z-10 underline decoration-stone-600 underline-offset-2 hover:text-stone-100 ${LINK}`}>
          also {a.source}
        </a>
      ))}
      {when && <time dateTime={story.date} className="tabular-nums">{when}</time>}
    </p>
  );
}

/** Why this story is yours: the title in your group, or the person you follow. */
export function RelatedTag({ story }: { story: Story }) {
  if (!story.related) return null;
  const { label, group, href } = story.related;
  const Icon = group ? Archive : UserRound;
  return (
    <Link href={href} className={`relative z-10 inline-flex max-w-full items-center gap-1.5 py-1 text-xs font-medium text-amber-300 hover:text-amber-200 ${LINK}`}>
      <Icon aria-hidden className="h-3 w-3 shrink-0" />
      <span className="truncate">{group ? `${label}, in ${group}` : `You follow ${label}`}</span>
    </Link>
  );
}

/** The link covers the whole card; the links inside sit above it. */
function Headline({ story, className }: { story: Story; className: string }) {
  return (
    <a href={story.url} target="_blank" rel="noopener noreferrer" className={`${className} text-pretty text-stone-50 after:absolute after:inset-0 after:content-[''] group-hover:text-white ${LINK}`}>
      {story.title}
    </a>
  );
}

function Photo({ src, className, eager }: { src: string; className: string; eager?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading={eager ? 'eager' : 'lazy'} referrerPolicy="no-referrer" className={`bg-stone-900 object-cover ${className}`} />
  );
}

export function LeadStory({ story, now }: { story: Story; now: number }) {
  return (
    <article className="group relative space-y-3">
      {story.image && <Photo src={story.image} eager className="aspect-video w-full rounded-[var(--radius-lg,14px)] border border-white/[0.06]" />}
      <div className="space-y-2">
        <Meta story={story} when={`${dayLabel(story.date, now)} ${clock(story.date)}`} />
        <h3>
          <Headline story={story} className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl" />
        </h3>
        {story.summary && <p className="max-w-prose text-[15px] leading-relaxed text-stone-300">{story.summary}</p>}
        <RelatedTag story={story} />
      </div>
    </article>
  );
}

/** One line of the wire: the time leads, because on a wire the time is the news. */
export function WireRow({ story, now, photo = true, fresh = false, dated = false }: { story: Story; now: number; photo?: boolean; fresh?: boolean; dated?: boolean }) {
  return (
    <article className="group relative flex gap-3 py-3.5 sm:gap-4">
      <time dateTime={story.date} className="w-11 shrink-0 pt-0.5 text-[13px] tabular-nums text-stone-400">
        {dated && dayLabel(story.date, now) !== 'Today'
          ? new Date(story.date).toLocaleDateString('en-GB', { ...ZONE, day: 'numeric', month: 'short' })
          : clock(story.date)}
        {fresh && (
          <span className="mt-1.5 block h-1.5 w-1.5 rounded-full bg-amber-500">
            <span className="sr-only">New since your last visit</span>
          </span>
        )}
      </time>
      <div className="min-w-0 flex-1 space-y-1">
        <h3 className="leading-snug">
          <Headline story={story} className="text-[15px] font-medium" />
        </h3>
        <Meta story={story} />
        <RelatedTag story={story} />
      </div>
      {photo && story.image && <Photo src={story.image} className="h-16 w-24 shrink-0 rounded-[var(--radius-md)] sm:h-[4.5rem] sm:w-28" />}
    </article>
  );
}
