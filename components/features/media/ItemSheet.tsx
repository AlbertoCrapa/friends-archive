'use client';

import { RatingMark } from './RatingMark';

// ============================================================================
// ItemSheet — what happens when you actually click one.
//
// A row and a cover both answer "what is in this archive". Neither answers the
// question a group of friends opens an archive to settle: SHALL WE, and WHAT
// DID YOU THINK. This is the surface for that, and it is built around three
// things in that order:
//
//   1. WHAT IT COSTS YOU. One number, in the same unit for all four media
//      types: minutes. A film's runtime, a series' episodes times their
//      length, a game's average playthrough, a book's pages at reading pace.
//      Nothing else on the sheet is set as large, because nothing else is
//      argued about as much.
//   2. WHERE EVERYONE IS. One line per member, live: who finished it, who is
//      in the middle of it, who has opted out. The list can only show you the
//      viewer's own state — here the whole room is on screen.
//   3. WHAT THEY SAID. The notes people leave when they finish (a column that
//      has been in the schema, and loaded by the archive, since the beginning
//      and has never had anywhere to appear), their rating when the ratings
//      migration is in, and the comment thread — inline, beside the artwork it
//      is about, instead of behind another dialog.
//
// Everything above the fold is drawn from data the archive ALREADY has, so the
// sheet is fully readable the instant it opens. The synopsis, the world's
// score and the billed cast arrive a moment later from the provider — once per
// title, then cached (hooks/useItemStory.ts). No artwork is re-fetched: the
// poster is the same file the row was already showing, asked for one size up.
// ============================================================================

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  FolderInput,
  Link2,
  MessageSquare,
  Pencil,
  Send, Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { GlideSelect } from '@/components/micro/GlideSelect';
import { useCritics } from '@/hooks/useCritics';
import { useBackCloses } from '@/hooks/useBackCloses';
import { cameBack } from '@/lib/cameBack';
import { PeekRating, RATING_WORDS } from '@/components/micro/PeekRating';
import { StatusMark } from '@/components/micro/StatusMark';
import { WarmTooltip, WarmTooltipGroup } from '@/components/micro/WarmTooltip';
import { NudgeFriend } from '@/components/features/nudges/NudgeFriend';
import { useNudgesReady } from '@/components/features/nudges/NudgeInbox';
import { useItemStory } from '@/hooks/useItemStory';
import { knownOf, useItemVerdicts, type Verdict } from '@/hooks/useItemVerdicts';
import {
  cn,
  formatRelativeDate,
  getPeople,
  getVisibleTags,
} from '@/lib/utils';
import type { PersonKey } from '@/lib/utils';
import { getStatusLabel, getStatusOptions } from '@/types';
import type { ItemStatus, MediaItemWithDetails, MediaType } from '@/types';
import { CommentThread } from './CommentThread';
import { EditMediaItemDialog } from './EditMediaItemDialog';
import { PosterGlow } from './MediaPoster';
import { StatusDot, statusOptions } from './StatusDot';
import { SheetBar, WhereToGet, WorkFacts, WorkIntro, WorkStory } from './WorkSheet';
import { CinemaShowtimes, maybeInCinemas } from '@/components/features/cinemas/CinemaShowtimes';

const STATUS_OPTIONS = statusOptions(getStatusOptions());

/** Whose name sits under the title, per type. */
const CREDIT_KEY: Record<MediaType, PersonKey> = {
  movie: 'director',
  tv_series: 'creator',
  book: 'author',
  video_game: 'developer',
};

const CREDIT_LABEL: Record<PersonKey, string> = {
  director: 'Directed by',
  creator: 'Created by',
  author: 'Written by',
  developer: 'Made by',
};

/** Whose name the provider is, for the attribution line every one of them asks for. */
const SOURCE_LABEL: Record<string, string> = {
  tmdb: 'TMDB',
  openlibrary: 'Open Library',
  rawg: 'RAWG',
};

/** The order the room reads in: you first, then by how far along people are. */
const STATUS_RANK: Record<ItemStatus, number> = {
  completed: 0,
  consuming: 1,
  plan_to_consume: 2,
  not_interested: 3,
};

export interface ItemSheetProps {
  item: MediaItemWithDetails | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  currentUserNickname: string | null;
  isMember: boolean;
  isOwner: boolean;
  /** The group's roster, so the room can name everyone — not only the finishers. */
  members: { id: string; nickname: string }[];
  /** The viewer's own live status, owned by the list this sheet was opened from. */
  status: ItemStatus;
  consumed: boolean;
  saving?: boolean;
  onStatus: (next: ItemStatus) => void;
  onUpdated?: (item: MediaItemWithDetails) => void;
  /** Provided where deleting is offered; the caller owns the undo. */
  onDelete?: () => void;
  /** Opens the send dialog for this one title. Members only. */
  onTransfer?: () => void;
  onToggleTag?: (tag: string) => void;
  activeTags?: string[];
}

/** How far down the last sheet was, for when you come back to it from another page. */
let lastScroll: { id: string; tops: number[] } | null = null;

export function ItemSheet(props: ItemSheetProps) {
  const { item, open, onOpenChange } = props;
  useBackCloses(open && !!item, () => onOpenChange(false), item?.id);
  const reduced = useReducedMotion();
  // Asked now: the portal draws the sheet a beat later, when the answer is gone.
  const restoring = useRef(useState(() => (open && cameBack() ? item?.id : undefined))[0]);

  // Phones get a sheet that is pulled up from the bottom edge and thrown back
  // down; desks get a panel. Same component, two shapes — measured rather than
  // guessed, because the drag has to be wired differently for each.
  // Nothing of the sheet is drawn on the server, so the first guess can be right.
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const dragControls = useDragControls();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {/* initial: open from the first paint means you came back to it. */}
      <AnimatePresence initial={false}>
        {open && item ? (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[var(--z-modal)] bg-black/70 backdrop-blur-[3px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
              />
            </DialogPrimitive.Overlay>

            <DialogPrimitive.Content asChild forceMount>
              <motion.div
                className={cn(
                  // Level with its own overlay, not above it: a dialog opened on
                  // top comes later in the page, so its overlay dims this sheet.
                  'fixed z-[var(--z-modal)] flex flex-col overflow-hidden border border-white/[0.09] bg-[var(--color-surface)] shadow-[var(--shadow-3)]',
                  // Phone: anchored to the bottom edge, never quite full height,
                  // so the archive stays visible behind it and the sheet reads
                  // as something laid over the list rather than a new page.
                  'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[20px] border-b-0',
                  // Desk: a panel, centred, with the two columns side by side.
                  'md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:h-[min(86vh,820px)] md:max-h-none md:w-[min(1080px,calc(100vw-4rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[var(--radius-lg)] md:border-b',
                )}
                initial={reduced ? { opacity: 0 } : narrow ? { y: '100%' } : { opacity: 0, scale: 0.97, y: 8 }}
                animate={reduced ? { opacity: 1 } : narrow ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : narrow ? { y: '100%' } : { opacity: 0, scale: 0.98 }}
                transition={
                  narrow
                    ? { type: 'spring', stiffness: 460, damping: 44, mass: 0.9 }
                    : { duration: 0.26, ease: [0.23, 1, 0.32, 1] }
                }
                // The gesture is bound to the grab bar only. A sheet that drags
                // from anywhere fights its own scrolling, and the fight is
                // always won by whichever one you did not mean.
                drag={narrow ? 'y' : false}
                dragControls={dragControls}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0.02, bottom: 0.55 }}
                onDragEnd={(_, info) => {
                  if (info.offset.y > 120 || info.velocity.y > 700) onOpenChange(false);
                }}
              >
                {/* Keyed by item: opening a different title through a link
                    starts the panel's own state over rather than carrying the
                    last one's draft note into it. */}
                <SheetBody
                  key={item.id}
                  {...props}
                  item={item}
                  dragControls={dragControls}
                  narrow={narrow}
                  restoring={restoring}
                />
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        ) : null}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}

function SheetBody({
  item,
  open,
  onOpenChange,
  userId,
  currentUserNickname,
  isMember,
  isOwner,
  members,
  status,
  consumed,
  saving,
  onStatus,
  onUpdated,
  onDelete,
  onTransfer,
  onToggleTag,
  activeTags = [],
  dragControls,
  narrow,
  restoring,
}: ItemSheetProps & {
  item: MediaItemWithDetails;
  dragControls: ReturnType<typeof useDragControls>;
  narrow: boolean;
  /** The title whose sheet is being put back, until it has been. */
  restoring: { current: string | undefined };
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const nudgesReady = useNudgesReady();
  const [commentCount, setCommentCount] = useState<number | null>(null);

  const { story, state: storyState } = useItemStory(item.external_id, open);
  const { critics, loading: criticsLoading } = useCritics(open ? item.external_id : null);
  const { verdicts, statuses, ratings, loaded, ratingsEnabled, saveNote, saveRating } = useItemVerdicts({
    itemId: item.id,
    enabled: open,
    known: knownOf(item, userId),
  });

  const creditKey = CREDIT_KEY[item.type];
  const credits = getPeople(item.metadata, creditKey);
  const tags = getVisibleTags(item);
  const activeTagSet = new Set(activeTags);
  const meta = item.metadata as {
    release_year?: number;
    publication_year?: number;
    duration_minutes?: number;
    seasons?: number;
    platform?: string;
  };
  const year = meta?.release_year ?? meta?.publication_year;

  /**
   * The room: every current member, with where they are on THIS item.
   *
   * A completion outranks a status row — finishing is a fact, the status is a
   * label — and the viewer's own line comes from the list they opened this
   * from, so the sheet and the row can never disagree about what the viewer
   * just clicked.
   */
  const finishedBy = useMemo(
    () => new Map(verdicts.map((verdict) => [verdict.userId, verdict])),
    [verdicts],
  );

  const room = useMemo(() => {
    const rows = members.map((member) => {
      const isYou = member.id === userId;
      const verdict = finishedBy.get(member.id);
      const memberStatus: ItemStatus = isYou
        ? status
        : verdict
          ? 'completed'
          : statuses[member.id] ?? 'plan_to_consume';
      return {
        id: member.id,
        nickname: isYou ? currentUserNickname ?? 'You' : member.nickname,
        isYou,
        status: memberStatus,
        verdict: isYou && !consumed ? undefined : verdict,
        /** Theirs whatever the status: a rating outlives going back to Planned. */
        rating: ratings[member.id],
      };
    });
    return rows
      // Someone reading a public archive they are not in is not part of the
      // room, and a line saying they have it "Planned" would be a fiction.
      .filter((row) => isMember || !row.isYou)
      .sort((a, b) => {
        if (a.isYou !== b.isYou) return a.isYou ? -1 : 1;
        const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status];
        if (rank !== 0) return rank;
        return a.nickname.localeCompare(b.nickname);
      });
  }, [members, userId, finishedBy, status, statuses, ratings, currentUserNickname, consumed, isMember]);

  // Everyone else's verdict. The viewer's own is right above, in the box they
  // can edit it in — printing it twice would read as two different people.
  const said = room.filter((entry) => !entry.isYou && entry.verdict?.note);
  /**
   * The room in one line. Six names is a list you read; "3 of 5 finished" is a
   * state you glance at, and it is the same sentence the archive's row-level
   * meter is drawing in dots.
   */
  const tally = useMemo(() => {
    const counts = { completed: 0, consuming: 0, planned: 0, out: 0 };
    for (const entry of room) {
      if (entry.status === 'completed') counts.completed += 1;
      else if (entry.status === 'consuming') counts.consuming += 1;
      else if (entry.status === 'not_interested') counts.out += 1;
      else counts.planned += 1;
    }
    const deciding = room.length - counts.out;
    return { ...counts, deciding, everyone: deciding > 0 && counts.completed === deciding };
  }, [room]);

  const groupRating = useMemo(() => {
    const values = Object.values(ratings);
    if (values.length === 0) return null;
    return { average: values.reduce((sum, n) => sum + n, 0) / values.length, count: values.length };
  }, [ratings]);

  const mine = finishedBy.get(userId);

  const yourLine = isMember ? (
    <YourLine
      status={status}
      consumed={consumed}
      saving={saving}
      mine={mine}
      rating={ratings[userId] ?? 0}
      ratingsEnabled={ratingsEnabled}
      onStatus={onStatus}
      onSaveNote={async (note) => {
        const { error } = await saveNote(userId, currentUserNickname, note);
        toast(
          error
            ? { message: 'Could not save your note. Please try again.' }
            : { tone: 'success', message: 'Your note is with the group' },
        );
      }}
      onRate={async (rating) => {
        const { error } = await saveRating(userId, rating);
        if (error) toast({ message: 'Could not save your rating. Please try again.' });
      }}
    />
  ) : null;

  const scroller = useRef<HTMLDivElement>(null);
  // The phone scrolls the whole body, a desk scrolls each column.
  const panes = () => (scroller.current ? [scroller.current, ...scroller.current.children] : []);
  useLayoutEffect(() => {
    if (restoring.current === item.id && lastScroll?.id === item.id) {
      const { tops } = lastScroll;
      panes().forEach((pane, i) => (pane.scrollTop = tops[i] ?? 0));
    }
    restoring.current = undefined;
    // Only as the sheet is put back on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <WarmTooltipGroup>
      {/* The grab bar. Present only on a phone, and the only thing the sheet
          can be dragged by. */}
      {narrow ? (
        <div
          onPointerDown={(event) => dragControls.start(event)}
          className="flex shrink-0 cursor-grab touch-none justify-center py-2.5 active:cursor-grabbing"
          aria-hidden
        >
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>
      ) : null}

      {/* Actions live in one bar at the top, in the same place in both shapes. */}
      {asking ? <NudgeFriend item={{ id: item.id, groupId: item.group_id, title: item.title, type: item.type, image: item.image_url ?? null, since: item.created_at, external_id: item.external_id }} userId={userId} nickname={currentUserNickname} open onClose={() => setAsking(false)} /> : null}
      <SheetBar type={item.type}>
        {isMember && nudgesReady && members.length > 1 ? (
          <Button variant="secondary" size="sm" className="h-9 gap-1.5" onClick={() => setAsking(true)}>
            <Send className="h-3.5 w-3.5" /> Nudge a friend
          </Button>
        ) : null}
        {/* A link to THIS title inside the archive. The sheet's id is in the
            address bar the whole time it is open (see GroupMediaSection), so
            sending a friend a film is one press, and what they open is the
            conversation about it rather than the top of a list. */}
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-stone-400 hover:text-stone-100"
          title="Copy link to this item"
          onClick={async () => {
            const url = `${window.location.origin}${window.location.pathname}?item=${item.id}`;
            try {
              await navigator.clipboard.writeText(url);
              toast({
                tone: 'success',
                message: (
                  <>
                    Link to <b>{item.title}</b> copied
                  </>
                ),
              });
            } catch {
              toast({ message: 'Could not copy the link — your browser blocked it.' });
            }
          }}
        >
          <Link2 className="h-3.5 w-3.5" />
        </Button>
        {item.external_url ? (
          <a href={item.external_url} target="_blank" rel="noopener noreferrer">
            <Button variant="ghost" size="sm" className="gap-1.5 text-stone-400 hover:text-stone-100">
              {SOURCE_LABEL[item.external_source ?? ''] ?? 'Source'}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </a>
        ) : null}
        {isMember && onTransfer ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-stone-400 hover:text-stone-100"
            title="Send to another archive"
            onClick={onTransfer}
          >
            <FolderInput className="h-3.5 w-3.5" />
          </Button>
        ) : null}
        {isMember ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-stone-400 hover:text-stone-100"
            title="Edit"
            onClick={() => setEditing(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        ) : null}
        {isMember && onDelete ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-stone-400 hover:text-red-400"
            title="Delete"
            onClick={() => {
              // The row leaves the archive and the toast holds the undo, so
              // the sheet has nothing left to show.
              onOpenChange(false);
              onDelete();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        ) : null}
        <DialogPrimitive.Close asChild>
          <Button variant="ghost" size="icon" className="h-9 w-9 text-stone-400 hover:text-stone-100" title="Close">
            <X className="h-4 w-4" />
          </Button>
        </DialogPrimitive.Close>
      </SheetBar>

      <div
        ref={scroller}
        onScrollCapture={() => (lastScroll = { id: item.id, tops: panes().map((pane) => pane.scrollTop) })}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:overflow-hidden"
      >
        {/* ── The work ───────────────────────────────────────────────────── */}
        <div className="relative md:h-full md:overflow-y-auto md:overscroll-contain">
          {/* The film tints its own sheet: a blurred copy of the poster we
              already have in cache, never a second image off the network. */}
          <PosterGlow src={item.image_url} shape="card" className="h-64 opacity-70" />

          <div className="relative px-4 pb-6 pt-4 md:px-6">
            <WorkIntro
              title={item.title}
              type={item.type}
              image={item.image_url}
              year={year}
              about="What the group has said about it, and what it is."
              credits={credits}
              creditLabel={CREDIT_LABEL[creditKey]}
              runtime={item.type === 'movie' ? meta?.duration_minutes : undefined}
              story={story}
              state={storyState}
            />

            {/* On a phone the group's column is far below: yours comes up here. */}
            {narrow && yourLine ? <div className="mt-4">{yourLine}</div> : null}

            <WorkStory story={story} state={storyState} hasLink={!!item.external_id} critics={critics} loading={criticsLoading} />

            <WhereToGet where={story?.where} country={story?.where_country} source={story?.where_source} type={item.type} />

            {/* A recent film: if it's on near you, how to go and see it. Renders
                nothing when it isn't, so older titles never show an empty box. */}
            {maybeInCinemas(item.type, year) && <CinemaShowtimes title={item.title} quiet />}

            {tags.length > 0 ? (
              <section className="mt-5">
                <h3 className="label-quiet">Tags</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((tag) => {
                    const active = activeTagSet.has(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          onToggleTag?.(tag);
                          onOpenChange(false);
                        }}
                        disabled={!onToggleTag}
                        className={cn(
                          'rounded-full border px-2.5 py-1 text-[11.5px] transition-colors',
                          active
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                            : 'border-white/[0.09] bg-white/[0.03] text-stone-400 hover:border-white/20 hover:text-stone-200',
                          onToggleTag ? 'cursor-pointer' : 'cursor-default',
                        )}
                        title={onToggleTag ? `Show everything tagged ${tag}` : undefined}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <WorkFacts facts={story?.facts} />

            <p className="mt-5 text-[11.5px] leading-relaxed text-stone-600">
              Added by{' '}
              <span className="text-stone-400">
                {item.added_by_profile?.nickname ?? 'someone who left'}
              </span>{' '}
              · {formatRelativeDate(item.created_at)}
              {item.external_source ? (
                <>
                  <br />
                  Story and artwork from {SOURCE_LABEL[item.external_source]}, cached — this item is
                  read from them once, not on every visit.
                </>
              ) : null}
            </p>
          </div>
        </div>

        {/* ── The group ──────────────────────────────────────────────────── */}
        <div className="border-t border-white/[0.06] bg-stone-950/40 md:h-full md:overflow-y-auto md:overscroll-contain md:border-l md:border-t-0">
          <div className="space-y-6 px-4 py-5 md:px-5">
            {narrow ? null : yourLine}

            <section>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="label-quiet flex items-center gap-1.5">
                  The room
                  {tally.everyone ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-emerald-300">
                      <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                      All in
                    </span>
                  ) : null}
                </h3>
                {loaded && groupRating ? (
                  <WarmTooltip
                    content={`${groupRating.count} ${groupRating.count === 1 ? 'friend has' : 'friends have'} rated it`}
                  >
                    <span className="text-[11.5px] text-stone-500">
                      Friends{' '}
                      <span className="font-semibold tabular-nums text-amber-400">
                        {groupRating.average.toFixed(1)}
                      </span>
                      <span className="text-stone-700">/5</span>
                    </span>
                  </WarmTooltip>
                ) : null}
              </div>

              <p className="mt-1.5 text-[12px] text-stone-500">
                <span className="text-stone-300 tabular-nums">
                  {tally.completed} of {tally.deciding}
                </span>{' '}
                finished
                {tally.consuming > 0 ? (
                  <>
                    <span className="text-stone-700"> · </span>
                    <span className="tabular-nums text-warn-400/90">{tally.consuming}</span> in
                    progress
                  </>
                ) : null}
                {tally.out > 0 ? (
                  <>
                    <span className="text-stone-700"> · </span>
                    <span className="tabular-nums">{tally.out}</span> sitting it out
                  </>
                ) : null}
              </p>

              <ul className="mt-2 space-y-0.5">
                {room.map((entry, index) => (
                  <motion.li
                    key={entry.id}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: Math.min(index * 0.03, 0.2), duration: 0.28 }}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[var(--radius-sm)] px-1.5 py-1.5',
                      entry.isYou && 'bg-white/[0.04]',
                    )}
                  >
                    <StatusMark
                      status={entry.status}
                      tone={entry.isYou ? 'you' : 'group'}
                      size={18}
                    />
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate text-[13px]',
                        entry.isYou ? 'font-semibold text-stone-100' : 'text-stone-300',
                        entry.status === 'not_interested' && 'text-stone-600',
                      )}
                    >
                      {entry.nickname}
                      {entry.isYou ? <span className="ml-1 text-[11px] text-stone-500">you</span> : null}
                    </span>
                    {entry.rating ? (
                      <span className="text-[12px]">
                        <RatingMark value={entry.rating} label="Rated" />
                      </span>
                    ) : null}
                    <span className="shrink-0 text-[11px] text-stone-600">
                      {entry.verdict
                        ? formatRelativeDate(entry.verdict.consumedAt)
                        : getStatusLabel(entry.status)}
                    </span>
                  </motion.li>
                ))}
              </ul>
              {!loaded ? (
                <p className="mt-2 inline-flex items-center gap-2 text-[11px] text-stone-600">
                  <Spinner className="h-3 w-3" />
                  Catching up with everyone…
                </p>
              ) : null}
            </section>

            {said.length > 0 ? (
              <section>
                <h3 className="label-quiet">What they said</h3>
                <ul className="mt-2.5 space-y-2">
                  {said.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-[var(--radius-md)] border border-white/[0.06] bg-white/[0.02] p-2.5"
                    >
                      <span className="block truncate text-[12.5px] font-semibold text-stone-200">
                        {entry.nickname}
                      </span>
                      <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-stone-400 [overflow-wrap:anywhere]">
                        {entry.verdict?.note}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section>
              <h3 className="label-quiet flex items-center gap-1.5">
                <MessageSquare className="h-3 w-3 text-stone-600" aria-hidden />
                Conversation
                {commentCount ? <span className="text-stone-600">({commentCount})</span> : null}
              </h3>
              <div className="mt-2.5">
                <CommentThread
                  itemId={item.id}
                  userId={userId}
                  currentUserNickname={currentUserNickname}
                  isMember={isMember}
                  isOwner={isOwner}
                  active={open}
                  scroll={false}
                  onCount={setCommentCount}
                />
              </div>
            </section>
          </div>
        </div>
      </div>

      {editing ? (
        <EditMediaItemDialog
          item={item}
          userId={userId}
          open
          onOpenChange={(next) => {
            if (!next) setEditing(false);
          }}
          onUpdated={(updated) => {
            onUpdated?.(updated);
            setEditing(false);
          }}
        />
      ) : null}
    </WarmTooltipGroup>
  );
}

/**
 * The viewer's own line: where they are, and what they thought.
 *
 * The note only exists once you have finished something, because that is
 * exactly what the row it is stored on means (one consumption record per member
 * per item). Un-finishing therefore takes the note with it, which is why the
 * control says so before you do it.
 */
function YourLine({
  status,
  consumed,
  saving,
  mine,
  rating,
  ratingsEnabled,
  onStatus,
  onSaveNote,
  onRate,
}: {
  status: ItemStatus;
  consumed: boolean;
  saving?: boolean;
  mine?: Verdict;
  /** 0 when the viewer has not rated it. */
  rating: number;
  ratingsEnabled: boolean;
  onStatus: (next: ItemStatus) => void;
  onSaveNote: (note: string | null) => Promise<void>;
  onRate: (rating: number | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(mine?.note ?? '');
  const [savingNote, setSavingNote] = useState(false);
  const lastLoaded = useRef(mine?.note ?? '');

  // The list's copy of the note is here at once, the live one a moment later.
  // Adopt it, but never over something the viewer has started typing.
  useEffect(() => {
    const incoming = mine?.note ?? '';
    const before = lastLoaded.current;
    lastLoaded.current = incoming;
    setDraft((typed) => (typed === before ? incoming : typed));
  }, [mine?.note]);

  const dirty = (mine?.note ?? '') !== draft.trim();

  const save = useCallback(async () => {
    setSavingNote(true);
    await onSaveNote(draft.trim() || null);
    setSavingNote(false);
  }, [draft, onSaveNote]);

  return (
    <section className="rounded-[var(--radius-md)] border border-white/[0.07] bg-white/[0.025] p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="label-quiet">You</h3>
        <span className={saving ? 'pointer-events-none opacity-60' : undefined}>
          <GlideSelect
            ariaLabel="Your status for this item"
            align="right"
            value={status}
            onChange={(next) => onStatus(next as ItemStatus)}
            label={<StatusDot status={status} />}
            options={STATUS_OPTIONS}
          />
        </span>
      </div>

      {/* Yours to change whenever you like. It stays through a change of status,
          so it is still here on something put back to Planned. */}
      {ratingsEnabled && (consumed || rating > 0) ? (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
          className="overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 pt-3">
            <PeekRating
              value={rating}
              onChange={(next) => void onRate(next || null)}
              size={22}
              ariaLabel="Your rating"
            />
            <span className="text-[11px] text-stone-500">{rating ? RATING_WORDS[rating - 1] : 'Rate it'}</span>
          </div>
        </motion.div>
      ) : null}

      <AnimatePresence initial={false} mode="popLayout">
        {consumed ? (
          <motion.div
            key="verdict"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden"
          >
            <div className="pt-3">
              <Textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={2}
                maxLength={500}
                placeholder="What did you make of it? Your friends see this."
                className="text-sm"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-stone-600">{draft.length}/500</span>
                <Button size="sm" onClick={save} disabled={!dirty || savingNote}>
                  {savingNote ? (
                    <span className="inline-flex items-center gap-2">
                      <Spinner />
                      Saving…
                    </span>
                  ) : (
                    'Save note'
                  )}
                </Button>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.p
            key="prompt"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pt-2.5 text-[12.5px] leading-relaxed text-stone-500"
          >
            <button
              type="button"
              onClick={() => onStatus('completed')}
              className="inline-flex cursor-pointer items-center gap-1.5 text-stone-300 underline decoration-dotted underline-offset-4 transition-colors hover:text-emerald-400"
            >
              <Check className="h-3.5 w-3.5" />
              Mark it finished
            </button>{' '}
            to leave the group a note about it.
          </motion.p>
        )}
      </AnimatePresence>
    </section>
  );
}
