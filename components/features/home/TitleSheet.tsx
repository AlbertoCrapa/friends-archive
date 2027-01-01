'use client';

// The sheet a title opens in when it is NOT yet in one of your groups (Home,
// a person's page, recommendations). Same size as the group's
// sheet and drawn by the same parts (media/WorkSheet), with adding it to a group
// where the group itself would be.

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus, Send, X } from 'lucide-react';
import { Dialog, DialogClose, DialogSheetBody, DialogSheetContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useItemStory } from '@/hooks/useItemStory';
import { useCritics } from '@/hooks/useCritics';
import { PosterGlow } from '@/components/features/media/MediaPoster';
import { SheetBar, WhereToGet, WorkFacts, WorkIntro, WorkStory } from '@/components/features/media/WorkSheet';
import { CinemaShowtimes, maybeInCinemas } from '@/components/features/cinemas/CinemaShowtimes';
import { useArchiveImport } from '@/components/features/groups/ArchiveImport';
import { useToast } from '@/components/ui/toast';
import { enqueue, isOffline } from '@/lib/offline';
import type { RailWork } from '@/lib/home';
import { useNudgeSender } from '@/components/features/nudges/NudgeInbox';

const NudgeFriend = dynamic(() => import('@/components/features/nudges/NudgeFriend').then((m) => m.NudgeFriend));

export interface SheetGroup {
  id: string;
  name: string;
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

/** The same sheet for a place that has no rail to add from (a nudge). */
export function TitleSheetAlone({ userId, ...rest }: { work: RailWork | null; onClose: () => void; groups: SheetGroup[]; userId: string }) {
  return <TitleSheet {...rest} onAdd={useAddWork(userId)} />;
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
  const { critics, loading } = useCritics(open ? work!.external_id : null);
  // Keep the last work on screen while the sheet animates out.
  const [shown, setShown] = useState<RailWork | null>(work);
  useEffect(() => {
    if (work) setShown(work);
  }, [work]);
  const w = work ?? shown;
  const sender = useNudgeSender();
  const [asking, setAsking] = useState(false);

  function add(group: SheetGroup) {
    if (w && onAdd(w, group)) onClose();
  }

  const actions = (
    <div className="space-y-2">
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
    {sender.ready && (
      <Button variant="secondary" size="lg" className="w-full" onClick={() => setAsking(true)}>
        <Send /> Nudge a friend
      </Button>
    )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogSheetContent
        open={open}
        onDismiss={onClose}
        // The size of the group's sheet.
        className="max-h-[92dvh] bg-[var(--color-surface)] md:h-[min(86vh,820px)] md:max-h-none md:w-[min(1080px,calc(100vw-4rem))]"
      >
        {w && (
          <>
            {asking && open && (
              <NudgeFriend
                item={{ title: w.title, type: w.type, image: w.image, external_id: w.external_id, year: w.year }}
                userId={sender.userId}
                nickname={sender.nickname}
                open
                onClose={() => setAsking(false)}
              />
            )}
            <SheetBar type={w.type}>
              <DialogClose asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9 text-stone-400 hover:text-stone-100" title="Close">
                  <X className="h-4 w-4" />
                </Button>
              </DialogClose>
            </SheetBar>
            <DialogSheetBody className="relative p-0 md:p-0">
              {/* The still, if there is one, is what this sheet has and the group's does not. */}
              <PosterGlow src={w.image} shape="card" className="h-64 opacity-70" />
              {w.backdrop && (
                <div className="relative -mb-20 h-44 [mask-image:linear-gradient(to_bottom,black_15%,transparent_72%)] md:-mb-32 md:h-80">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img key={w.backdrop} src={w.backdrop} alt="" className="h-full w-full object-cover" />
                </div>
              )}
              {/* Desk: the title on the left as in a group, and where the group would be, what you can do with it. */}
              <div className="relative gap-x-10 px-4 pb-6 pt-4 md:grid md:grid-cols-[minmax(0,1fr)_19rem] md:px-6">
                <div>
                  <WorkIntro title={w.title} type={w.type} image={w.image} year={w.year} about="What it is, and a way to add it to a group." story={story} state={state} />
                  <div className="mt-4 md:hidden">{actions}</div>
                  <WorkStory story={story} state={state} hasLink critics={critics} loading={loading} />
                </div>
                <aside>
                  <div className="md:sticky md:top-6">
                    <div className="hidden md:block">{actions}</div>
                    <WhereToGet where={story?.where} country={story?.where_country} source={story?.where_source} type={w.type} />
                    <WorkFacts facts={story?.facts} />
                  </div>
                </aside>
                {(inCinemas || maybeInCinemas(w.type, w.year)) && (
                  <div className="md:col-span-2">
                    <CinemaShowtimes title={w.title} quiet={!inCinemas} />
                  </div>
                )}
              </div>
            </DialogSheetBody>
          </>
        )}
      </DialogSheetContent>
    </Dialog>
  );
}
