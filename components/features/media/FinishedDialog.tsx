'use client';

// ============================================================================
// FinishedDialog — the moment a title is finished: a tick that lands, and two
// things nobody has to answer.
//
// The stars are the member's own rating, the one the item sheet edits
// (hooks/useItemVerdicts), and they are what "Recommended for this group" is
// built from (lib/home.ts, tasteOf). The words go into the item's conversation,
// like any other comment.
// ============================================================================

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import { PeekRating, RATING_WORDS } from '@/components/micro/PeekRating';
import { StatusMark } from '@/components/micro/StatusMark';
import { Button } from '@/components/ui/button';
import { Dialog, DialogSheetContent, DialogSheetFooter, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { knownOf, useItemVerdicts } from '@/hooks/useItemVerdicts';
import { isOffline } from '@/lib/offline';
import { sendComment } from './CommentThread';
import { MediaPoster } from './MediaPoster';
import { COMMENT_MAX_LENGTH } from '@/types';
import type { MediaItemWithDetails } from '@/types';

const EASE = [0.23, 1, 0.32, 1] as const;
const LOVED = 4;

interface Props {
  /** The title just finished, or null when there is nothing to celebrate. */
  item: MediaItemWithDetails | null;
  userId: string;
  nickname: string | null;
  onClose: () => void;
}

export function FinishedDialog({ item, userId, nickname, onClose }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  // The last title stays on screen while the sheet animates out.
  const [shown, setShown] = useState(item);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  if (item && item !== shown) {
    setShown(item);
    setDraft('');
  }

  // Read as well as written: a title finished for the second time still has the
  // stars it was given the first.
  const { ratings, loaded, ratingsEnabled, saveRating } = useItemVerdicts({
    itemId: shown?.id ?? null,
    enabled: !!item,
    known: shown ? knownOf(shown, userId) : undefined,
  });
  const rating = ratings[userId] ?? 0;
  const saving = useRef<Promise<void> | null>(null);

  function rate(next: number) {
    if (next) navigator.vibrate?.(next >= LOVED ? [12, 40, 18] : 12);
    saving.current = saveRating(userId, next || null).then(({ error }) => {
      if (error) toast({ message: 'Could not save your rating. Please try again.' });
    });
  }

  // Only films and series feed the recommendations, so only they promise it.
  const guides = !!shown?.external_id?.startsWith('tmdb:');

  function close() {
    onClose();
    // The rail under the archive is drawn on the server from these stars.
    if (guides && !isOffline()) void saving.current?.then(() => router.refresh());
    saving.current = null;
  }

  async function finish() {
    const body = draft.trim();
    if (body && shown) {
      setPosting(true);
      const posted = await sendComment(shown.id, userId, nickname, body);
      setPosting(false);
      if (!posted) {
        toast({ message: 'Could not post your comment right now. Please try again.' });
        return;
      }
      toast({ tone: 'success', message: 'Your comment is with the group' });
    }
    close();
  }

  return (
    <Dialog open={!!item} onOpenChange={(next) => !next && close()}>
      <DialogSheetContent
        open={!!item}
        onDismiss={close}
        aria-describedby={undefined}
        className="md:w-[22rem]"
        // A stray press beside the popup must not throw away something typed.
        onInteractOutside={(event) => {
          if (draft.trim()) event.preventDefault();
        }}
      >
        {shown ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-6 text-center md:pt-9">
            <Landing key={shown.id} item={shown} loved={rating >= LOVED} />
            <DialogTitle className="relative mt-6 line-clamp-3 leading-snug [overflow-wrap:anywhere]">{shown.title}</DialogTitle>
            <p className="relative mt-1.5 text-[13px] text-stone-400">Finished. How was it?</p>
            {loaded && !ratingsEnabled ? null : (
              <>
                {/* The question is the stars, so they are drawn larger than on the item sheet. */}
                <div className="[&_.mi-rating]:[--pr-size:36px]!">
                  <PeekRating value={rating} onChange={rate} size={36} />
                </div>
                {/* Always two lines, so nothing below moves under the thumb. */}
                <p aria-live="polite" className="mt-3 text-[13px] text-stone-400">
                  <span className="block font-semibold text-stone-100">
                    {rating ? RATING_WORDS[rating - 1] : 'Only if you want to'}
                  </span>
                  {!rating || !guides
                    ? 'Yours to change at any time'
                    : rating >= LOVED
                      ? 'The group gets more like this'
                      : rating < 3
                        ? 'It will not guide the suggestions'
                        : 'Noted, the suggestions stay as they are'}
                </p>
              </>
            )}
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={2}
              maxLength={COMMENT_MAX_LENGTH}
              aria-label="Comment"
              placeholder="Leave the group a comment…"
              className="mt-4 text-left text-sm"
            />
          </div>
        ) : null}
        <DialogSheetFooter>
          <Button
            size="lg"
            variant={rating || draft.trim() ? 'primary' : 'secondary'}
            className="w-full"
            disabled={posting}
            onClick={() => void finish()}
          >
            {draft.trim() ? 'Post comment' : rating ? 'Done' : 'Skip'}
          </Button>
        </DialogSheetFooter>
      </DialogSheetContent>
    </Dialog>
  );
}

/** The artwork settles, then the same tick the archive uses draws itself on it. */
function Landing({ item, loved }: { item: MediaItemWithDetails; loved: boolean }) {
  const still = useReducedMotion();
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLanded(true), 260);
    return () => clearTimeout(timer);
  }, []);
  const done = landed || !!still;

  return (
    <div className="relative mx-auto w-24">
      {done && !still ? <Sparks className="text-emerald-400" /> : null}
      {loved && !still ? <Sparks className="text-[var(--color-accent)]" /> : null}
      <motion.div
        initial={still ? false : { scale: 0.86, opacity: 0 }}
        animate={{ scale: loved && !still ? [1, 1.06, 1] : 1, opacity: 1 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        <MediaPoster src={item.image_url} type={item.type} size="xl" priority className="shadow-[var(--shadow-3)]" />
      </motion.div>
      <motion.span
        className="absolute -bottom-3 -right-3 grid h-11 w-11 place-items-center rounded-full border border-white/[0.09] bg-[var(--color-surface-elevated)] shadow-[var(--shadow-3)]"
        initial={still ? false : { scale: 0 }}
        animate={{ scale: done ? 1 : 0 }}
        transition={{ type: 'spring', stiffness: 520, damping: 18 }}
      >
        <StatusMark status={done ? 'completed' : 'plan_to_consume'} tone="you" size={26} />
      </motion.span>
    </div>
  );
}

/** One ring and twelve dots thrown clear of the artwork, once. */
function Sparks({ className }: { className: string }) {
  return (
    <span aria-hidden className={`pointer-events-none absolute left-1/2 top-1/2 ${className}`}>
      <motion.span
        className="absolute -left-20 -top-20 h-40 w-40 rounded-full border-2 border-current"
        initial={{ scale: 0.5, opacity: 0.6 }}
        animate={{ scale: 1.7, opacity: 0 }}
        transition={{ duration: 0.8, ease: EASE, opacity: { duration: 0.8, ease: 'easeIn' } }}
      />
      {Array.from({ length: 12 }, (_, i) => {
        const angle = (i / 12) * Math.PI * 2 + 0.26;
        const reach = i % 2 ? 150 : 120;
        return (
          <motion.span
            key={i}
            className="absolute -left-[3px] -top-[3px] h-1.5 w-1.5 rounded-full bg-current"
            initial={{ x: 0, y: 0, opacity: 1 }}
            animate={{ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.9, ease: EASE, opacity: { duration: 0.9, ease: 'easeIn' } }}
          />
        );
      })}
    </span>
  );
}
