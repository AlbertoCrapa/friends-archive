'use client';

// What a title IS, whoever is looking: the bar, the poster and name, scores,
// synopsis, cast, reviews, where to watch and the facts. The group's sheet (ItemSheet) puts
// its own things around it, the one for a title you do not have yet (TitleSheet)
// a way to add it: the same page in both, so neither feels like another app.

import { useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { PersonName } from '@/components/features/people/PersonName';
import type { StoryState } from '@/hooks/useItemStory';
import type { Critics } from '@/lib/ratings';
import { cn, formatMinutes, posterAtDetailSize } from '@/lib/utils';
import { getTypeLabel } from '@/types';
import type { ItemStory, MediaType, StoryFact, WhereEntry } from '@/types';
import { CastRow } from './CastRow';
import { CriticReviews, CriticScores } from './Critics';
import { MediaPoster, TYPE_ICONS } from './MediaPoster';
import { StoreMark, hasStoreMark } from './StoreMark';

/** The line at the top of the sheet: what kind of thing this is, and what you can do. */
export function SheetBar({ type, children }: { type: MediaType; children: React.ReactNode }) {
  const TypeGlyph = TYPE_ICONS[type];
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2 md:px-4">
      <span className="inline-flex min-w-0 items-center gap-2 text-[11.5px] text-stone-500">
        <TypeGlyph className="h-3.5 w-3.5 shrink-0 text-stone-600" aria-hidden />
        <span className="truncate">{getTypeLabel(type)}</span>
      </span>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </div>
  );
}

export function WorkIntro({
  title,
  type,
  image,
  year,
  about,
  credits = [],
  creditLabel,
  runtime,
  story,
  state,
}: {
  title: string;
  type: MediaType;
  image: string | null;
  year?: number | null;
  /** What the sheet holds, for a screen reader. */
  about: string;
  credits?: { name: string; url?: string }[];
  creditLabel?: string;
  /** Minutes we know ourselves, until the provider says better. */
  runtime?: number;
  story: ItemStory | null;
  state: StoryState;
}) {
  return (
    <div className="flex gap-4">
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: [0.23, 1, 0.32, 1] }}
        className="shrink-0"
      >
        <MediaPoster
          src={posterAtDetailSize(image)}
          preview={image}
          type={type}
          size="xl"
          priority
          className="w-[104px] shadow-[var(--shadow-3)] sm:w-[132px]"
        />
      </motion.div>

      <div className="min-w-0 flex-1 pt-0.5">
        <DialogPrimitive.Title asChild>
          <h2 className="type-head text-[clamp(1.4rem,5vw,2.1rem)] text-stone-50">
            {title}
          </h2>
        </DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          {getTypeLabel(type)}
          {year ? `, ${year}` : ''}. {about}
        </DialogPrimitive.Description>

        <p className="mt-1.5 text-[13px] leading-relaxed text-stone-400">
          {year ? <span className="tabular-nums">{year}</span> : null}
          {year && credits.length > 0 ? <span className="text-stone-700"> · </span> : null}
          {credits.length > 0 ? (
            <>
              <span className="text-stone-600">{creditLabel} </span>
              {credits.map((person, index) => (
                <span key={person.name}>
                  {index > 0 ? ', ' : ''}
                  <PersonName
                    person={person}
                    className="text-stone-300 underline decoration-dotted underline-offset-2 hover:text-amber-400"
                    plainClassName="text-stone-300"
                  />
                </span>
              ))}
            </>
          ) : null}
        </p>

        <div className="mt-4">
          <TimeCost minutes={story?.minutes ?? runtime} basis={story?.minutes ? story.minutes_basis : runtime ? 'Runtime' : undefined} pending={state === 'loading'} />
        </div>
      </div>
    </div>
  );
}

export function WorkStory({
  story,
  state,
  hasLink,
  critics,
  loading,
}: {
  story: ItemStory | null;
  state: StoryState;
  hasLink: boolean;
  critics: Critics;
  loading: boolean;
}) {
  return (
    <>
      <CriticScores score={story?.score} critics={critics} loading={loading} className="mt-4 lg:[&_ul]:flex lg:[&_li]:flex-auto" />

      {story?.tagline ? (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.06 }}
          className="mt-5 text-[13.5px] italic leading-relaxed text-stone-400"
        >
          “{story.tagline}”
        </motion.p>
      ) : null}

      <Synopsis text={story?.synopsis} state={state} hasLink={hasLink} />

      {story?.cast && story.cast.length > 0 ? (
        <CastRow cast={story.cast} />
      ) : story?.people && story.people.length > 0 ? (
        <section className="mt-5">
          <h3 className="label-quiet">With</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-stone-300">
            {story.people.join(' · ')}
          </p>
        </section>
      ) : null}

      <CriticReviews critics={critics} />
    </>
  );
}

export function WorkFacts({ facts }: { facts?: StoryFact[] }) {
  if (!facts?.length) return null;
  return (
    <section className="mt-5">
      <h3 className="label-quiet">Details</h3>
      <dl className="mt-2 divide-y divide-white/[0.05] border-y border-white/[0.05]">
        {facts.map((fact) => (
          <div key={fact.label} className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className="text-[12px] text-stone-500">{fact.label}</dt>
            <dd className="text-right text-[12.5px] text-stone-300">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The headline number: how much of your life this asks for.
 *
 * Four media types, one unit. It is the only figure on the sheet set at display
 * size, because "is it three hours or sixty" is the question a group actually
 * has to agree on before anything else matters.
 */
function TimeCost({
  minutes,
  basis,
  pending,
}: {
  minutes?: number;
  basis?: string;
  pending: boolean;
}) {
  const label = formatMinutes(minutes);

  if (!label) {
    return pending ? (
      <div className="h-[42px] w-28 animate-pulse rounded-[var(--radius-sm)] bg-white/[0.05]" />
    ) : null;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.34, ease: [0.23, 1, 0.32, 1] }}
    >
      <span className="type-display block text-[1.9rem] leading-none text-stone-50 tabular-nums">
        {label}
      </span>
      {basis ? <span className="mt-1 block text-[11px] text-stone-500">{basis}</span> : null}
    </motion.div>
  );
}

/** What the heading calls the row, per medium. */
const WHERE_TITLE: Record<MediaType, string> = {
  movie: 'Where to watch',
  tv_series: 'Where to watch',
  book: 'Where to read',
  video_game: 'Where to play',
};

/** The suffix on a chip. Streaming says nothing — it is the default reading. */
const WHERE_KIND_LABEL: Record<WhereEntry['kind'], string | null> = {
  stream: null,
  rent: 'rent',
  buy: 'buy',
};

/**
 * WHERE YOU CAN ACTUALLY GET IT — the one part of the sheet that answers
 * "fine, but can we watch it tonight".
 *
 * Absent means nobody told us, and the row simply is not there: an empty
 * "Where to watch" heading would read as "nowhere", which is a much stronger
 * claim than we are entitled to make. Every chip is a link out, so this is
 * the only place on the sheet that can end the evening's argument.
 */
export function WhereToGet({
  where,
  country,
  source,
  type,
}: {
  where?: WhereEntry[];
  country?: string;
  source?: string;
  type: MediaType;
}) {
  if (!where || where.length === 0) return null;

  return (
    <section className="mt-5">
      <h3 className="label-quiet">
        {WHERE_TITLE[type]}
        {country ? <span className="ml-1.5 text-stone-600">in {country}</span> : null}
      </h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {where.map((place) => {
          const kind = WHERE_KIND_LABEL[place.kind];
          return (
            <a
              key={`${place.kind}:${place.name}`}
              href={place.url}
              target="_blank"
              rel="noopener noreferrer"
              title={
                place.via === 'justwatch'
                  ? `${place.name} has it — opens the JustWatch page, which knows the way in`
                  : `Opens ${place.name}`
              }
              className={cn(
                'group flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.03] py-1 pr-2.5 text-[11.5px] text-stone-300 transition-colors hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-amber-200',
                // A mark sits in the chip's own inset. Films get a logo from
                // the provider's CDN, game stores get an inlined brand glyph,
                // and anything we cannot draw honestly gives the space back to
                // the name rather than showing an empty square.
                place.logo_url || hasStoreMark(place.name) ? 'pl-1' : 'pl-2.5',
              )}
            >
              {place.logo_url ? (
                <img
                  src={place.logo_url}
                  alt=""
                  width={18}
                  height={18}
                  loading="lazy"
                  className="h-[18px] w-[18px] rounded-[5px] object-cover"
                />
              ) : (
                <StoreMark
                  name={place.name}
                  className="h-[18px] w-[18px] p-[2px] text-stone-400 transition-colors group-hover:text-amber-300"
                />
              )}
              <span>{place.name}</span>
              {kind ? <span className="text-stone-500 group-hover:text-amber-500/70">{kind}</span> : null}
              <ArrowUpRight className="h-3 w-3 text-stone-600 group-hover:text-amber-400" />
            </a>
          );
        })}
      </div>
      {source ? (
        <p className="mt-1.5 text-[11px] text-stone-600">Availability from {source}</p>
      ) : null}
    </section>
  );
}

/** The synopsis, clamped to four lines until asked to open. */
export function Synopsis({
  text,
  state,
  hasLink,
}: {
  text?: string;
  state: string;
  hasLink: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!text) {
    if (state === 'loading' && hasLink) {
      return (
        <div className="mt-5 space-y-2" aria-hidden>
          {[0, 1, 2].map((line) => (
            <div
              key={line}
              className="h-3 animate-pulse rounded bg-white/[0.05]"
              style={{ width: `${[96, 90, 62][line]}%` }}
            />
          ))}
        </div>
      );
    }
    return null;
  }

  return (
    <section className="mt-5">
      <motion.p
        layout="position"
        className={cn(
          'whitespace-pre-line text-[13.5px] leading-relaxed text-stone-300',
          !open && 'line-clamp-4',
        )}
      >
        {text}
      </motion.p>
      {text.length > 260 ? (
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className="mt-1.5 cursor-pointer text-[11.5px] text-amber-500/80 transition-colors hover:text-amber-400"
        >
          {open ? 'Less' : 'More'}
        </button>
      ) : null}
    </section>
  );
}
