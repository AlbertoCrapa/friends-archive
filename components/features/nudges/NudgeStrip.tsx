'use client';

import { StatusMark } from '@/components/micro/StatusMark';
import { SOMEDAY, canTone, dayName, toneOf, verb, verbs, type Nudge } from '@/lib/nudges';

const monthOf = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'long' }) : '');

/** One sentence, one lit word: the thing you are being asked. */
function NudgeWords({ nudge: i }: { nudge: Nudge }) {
  const { work, friend } = i;
  const now = new Date();
  const other = i.offers[0];
  if (i.status === 'accepted') {
    if (i.kind === 'together') return <>You and {friend} {verb(work.type)} {work.title} <b>{i.days.length && i.due ? dayName(i.due, now) : SOMEDAY}</b></>;
    if (i.kind === 'swap' && i.sent && other) return <>{friend} {verbs(work.type)} {work.title}, you {verb(other.type)} <b>{other.title}</b></>;
    if (i.kind === 'swap' && other) return <>{friend} {verbs(other.type)} {other.title}, you {verb(work.type)} <b>{work.title}</b></>;
    return <>You told {friend} you&rsquo;d {verb(work.type)} <b>{work.title}</b></>;
  }
  if (i.kind === 'together') return <>{friend} wants to {verb(work.type)} {work.title} with you <b>{i.days.length ? dayName(i.days[0], now) : SOMEDAY}</b></>;
  if (i.kind === 'swap' && other) return <>{friend} {verbs(other.type)} {other.title} if you {verb(work.type)} <b>{work.title}</b></>;
  if (i.kind === 'forgotten') return <>On your list since {monthOf(work.since)}: <b>{work.title}</b></>;
  return <>{friend} thinks you&rsquo;ll love <b>{work.title}</b></>;
}

/** Under the sentence: where it stands. */
function standing(i: Nudge): string {
  if (i.status === 'open') return 'Waiting for you';
  const when = i.due ? dayName(i.due, new Date()) : '';
  return i.kind === 'together' ? 'You both said yes' : `You said yes, until ${when}`;
}

/**
 * The card a friend gets: real posters, and over them one drawing (public/nudges,
 * drawn in scripts/nudge-art.html) whose colour lights the strip (`.nudge` in globals.css).
 */
export function NudgeStrip({ nudge, onOpen, bare }: { nudge: Nudge; onOpen?: () => void; bare?: boolean }) {
  const { kind, work } = nudge;
  const tone = toneOf(kind, nudge.tone);
  const posters = kind === 'swap' ? [nudge.offers[0]?.image, work.image] : [work.image];
  const inside = (
    /* eslint-disable @next/next/no-img-element */
    <>
      <span className="nudge-light" aria-hidden />
      <span className="nudge-art" aria-hidden>
        {posters.map((src, n) => (src ? <img key={n} src={src} alt="" className="nudge-poster" /> : <span key={n} className="nudge-poster" />))}
        <img src={`/nudges/${canTone(kind) ? `${kind}-${tone}` : kind}.webp`} alt="" className="nudge-drawing" />
      </span>
      <span className="nudge-words">
        <span className="line-clamp-4 text-[15px] font-semibold leading-snug tracking-[-0.01em] sm:text-base sm:leading-snug"><NudgeWords nudge={nudge} /></span>
        {nudge.note && nudge.status === 'open' && <span className="mt-1 line-clamp-2 break-words text-[13px] leading-snug text-stone-200">“{nudge.note}”</span>}
        {!bare && (
          <span className="mt-2 flex items-center gap-1.5 text-[13px] leading-tight text-stone-200">
            <StatusMark status={nudge.status === 'open' ? 'plan_to_consume' : 'consuming'} size={16} className="shrink-0" />
            {standing(nudge)}
          </span>
        )}
      </span>
    </>
    /* eslint-enable @next/next/no-img-element */
  );
  const look = canTone(kind) ? tone : kind;
  return onOpen ? (
    <button type="button" onClick={onOpen} data-kind={kind} data-look={look} className="nudge cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/80">{inside}</button>
  ) : (
    <div data-kind={kind} data-look={look} className="nudge">{inside}</div>
  );
}
