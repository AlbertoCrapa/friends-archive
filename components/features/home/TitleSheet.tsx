'use client';

// The sheet a title opens in when it is NOT yet in one of your groups (Home,
// a person's page, recommendations). Same size and shell as the group item
// sheet, and the same sections — synopsis, cast, where to watch — plus what only
// makes sense from outside a group: critics' scores, "add to a group", and for a
// film in cinemas, where and when it's on near you (last: it is the tallest,
// most changing part, so it sits under the steady ones).

import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Dialog, DialogClose, DialogSheetBody, DialogSheetContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useItemStory } from '@/hooks/useItemStory';
import { CastRow } from '@/components/features/media/CastRow';
import { Synopsis, WhereToGet } from '@/components/features/media/ItemSheet';
import { CinemaShowtimes, maybeInCinemas } from '@/components/features/cinemas/CinemaShowtimes';
import { useArchiveImport } from '@/components/features/groups/ArchiveImport';
import { useToast } from '@/components/ui/toast';
import { enqueue, isOffline } from '@/lib/offline';
import type { RailWork } from '@/lib/home';
import type { Rating } from '@/lib/ratings';

const TYPE_LABEL = { movie: 'Film', tv_series: 'Series', book: 'Book', video_game: 'Game' } as const;
const RATINGS_TTL = 7 * 24 * 3600_000;

export interface SheetGroup {
  id: string;
  name: string;
}

export function useRatings(id: string | null) {
  const [ratings, setRatings] = useState<Rating[]>([]);
  useEffect(() => {
    setRatings([]);
    if (!id?.startsWith('tmdb:')) return;
    const key = `fa:ratings:${id}`;
    try {
      const cached = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (cached && Date.now() - cached.at < RATINGS_TTL) return setRatings(cached.ratings);
    } catch {}
    let live = true;
    fetch(`/api/ratings?id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : { ratings: [] }))
      .then(({ ratings: found }: { ratings: Rating[] }) => {
        if (!live) return;
        setRatings(found);
        // None can also mean the service was down: ask again next time.
        if (found.length === 0) return;
        try {
          localStorage.setItem(key, JSON.stringify({ at: Date.now(), ratings: found }));
        } catch {}
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return ratings;
}

/** Adds a work to a group through the import runner. False when one is already running. */
export function useAddWork(userId: string) {
  const archiveImport = useArchiveImport();
  const { toast } = useToast();
  return (work: RailWork, group: SheetGroup, onDone?: (ok: boolean) => void): boolean => {
    if (isOffline()) {
      enqueue({
        kind: 'add_item',
        userId,
        row: { id: crypto.randomUUID(), group_id: group.id, added_by: userId, title: work.title, type: work.type, genre: null, metadata: {} },
        status: 'plan_to_consume',
        at: new Date().toISOString(),
        externalId: work.external_id,
      }).then(
        () => toast({ message: `${work.title} goes to ${group.name} when you are back online.` }),
        () => {
          toast({ message: 'Could not save this change on the device.', tone: 'destructive' });
          onDone?.(false);
        },
      );
      return true;
    }
    const started = archiveImport.start({
      groupId: group.id,
      groupName: group.name,
      userId,
      invalid: 0,
      items: [{ title: work.title, type: work.type, status: 'plan_to_consume', genre: null, metadata: {}, external_id: work.external_id, external_url: null }],
      onDone,
    });
    if (!started) toast({ message: 'Another import is running. Try again in a moment.', tone: 'destructive' });
    return started;
  };
}

export function TitleSheet({
  work,
  onClose,
  groups,
  onAdd,
  inCinemas = false,
}: {
  work: RailWork | null;
  onClose: () => void;
  groups: SheetGroup[];
  /** Starts the add. False when it could not start: the sheet stays open. */
  onAdd: (work: RailWork, group: SheetGroup) => boolean;
  /** Known to be in cinemas (the "In cinemas now" rail): always show the section. */
  inCinemas?: boolean;
}) {
  const open = work !== null;
  const { story, state } = useItemStory(work?.external_id ?? null, open);
  const ratings = useRatings(open ? work!.external_id : null);
  // Keep the last work on screen while the sheet animates out.
  const [shown, setShown] = useState<RailWork | null>(work);
  useEffect(() => {
    if (work) setShown(work);
  }, [work]);
  const w = work ?? shown;

  function add(group: SheetGroup) {
    if (w && onAdd(w, group)) onClose();
  }

  const scores = (
    <div className="flex flex-wrap gap-2">
      {story?.score && (
        <span className="rounded-[var(--radius-sm)] border border-stone-800 bg-stone-950/40 px-2.5 py-1.5 text-xs text-stone-400">
          <span className="text-sm font-semibold text-stone-50">{story.score.value.toFixed(1)}</span> {story.score.label}
        </span>
      )}
      {ratings.map((r) => (
        <span key={r.source} className="rounded-[var(--radius-sm)] border border-stone-800 bg-stone-950/40 px-2.5 py-1.5 text-xs text-stone-400">
          <span className="text-sm font-semibold text-stone-50">{r.value}</span> {r.source}
        </span>
      ))}
    </div>
  );

  const addButton = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="w-full" size="lg">
          <Plus /> Add to a group
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Add to…</DropdownMenuLabel>
        {groups.length === 0 ? (
          <DropdownMenuItem disabled>Create a group first</DropdownMenuItem>
        ) : (
          groups.map((g) => (
            <DropdownMenuItem key={g.id} onSelect={() => add(g)} className="cursor-pointer">
              {g.name}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogSheetContent
        open={open}
        onDismiss={onClose}
        // The group item sheet's size, so a title looks the same wherever it opens.
        className="max-h-[92dvh] md:h-[min(86vh,820px)] md:w-[min(1080px,calc(100vw-4rem))] md:max-w-none"
      >
        {w && (
          <DialogSheetBody className="p-0 md:p-0">
            <div className={`relative overflow-hidden ${w.backdrop || w.image ? 'h-56 md:h-80' : ''}`}>
              {/* The poster you pressed, blurred: it is on the device, so the top is never empty while the still loads. */}
              {w.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={w.image} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl" />
              )}
              {w.backdrop && (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={w.backdrop} src={w.backdrop} alt="" className="relative h-full w-full object-cover" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0b0b0f] via-[#0b0b0f]/40 to-transparent" />
              <DialogClose
                className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-black/50 text-stone-100 backdrop-blur hover:bg-black/70"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </DialogClose>
              <div className="absolute inset-x-0 bottom-0 px-4 pb-4 md:px-8 md:pb-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-stone-400">
                  {[TYPE_LABEL[w.type], w.year, story?.minutes ? `${Math.floor(story.minutes / 60)}h ${story.minutes % 60}m` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <DialogTitle className="mt-1 font-sans text-2xl leading-tight md:text-4xl">{w.title}</DialogTitle>
              </div>
            </div>

            <div className="grid gap-x-10 px-4 pb-8 md:grid-cols-[minmax(0,1fr)_17rem] md:px-8">
              <div className="min-w-0">
                <div className="mt-4 md:hidden">{scores}</div>
                <Synopsis text={story?.synopsis} state={state} hasLink />
                {story?.cast && story.cast.length > 0 && <CastRow cast={story.cast} />}
                <WhereToGet where={story?.where} country={story?.where_country} source={story?.where_source} type={w.type} />
                <div className="mt-6 md:hidden">{addButton}</div>
              </div>

              {/* Desk: poster, scores and the action in a column that stays put. */}
              <aside className="hidden md:block">
                <div className="sticky top-6 mt-6 space-y-4">
                  {w.image && w.type !== 'video_game' && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={w.image} alt="" className="aspect-[2/3] w-full rounded-[var(--radius-md)] border border-white/10 object-cover shadow-2xl" />
                  )}
                  {scores}
                  {addButton}
                </div>
              </aside>

              {(inCinemas || maybeInCinemas(w.type, w.year)) && (
                <div className="md:col-span-2">
                  <CinemaShowtimes title={w.title} quiet={!inCinemas} />
                </div>
              )}
            </div>
          </DialogSheetBody>
        )}
      </DialogSheetContent>
    </Dialog>
  );
}
