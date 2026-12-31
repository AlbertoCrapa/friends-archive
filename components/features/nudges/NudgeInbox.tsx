'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Dialog, DialogSheetBody, DialogSheetContent, DialogSheetFooter, DialogSheetHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { StatusMark } from '@/components/micro/StatusMark';
import { ChoiceChip } from '@/components/micro/ChoiceChip';
import { answerNudge } from '@/app/actions/nudges';
import { blockedOffline } from '@/lib/offline';
import { current, dayName, dayOf, verb, verbed, verbs, type Nudge, type NudgeWork } from '@/lib/nudges';
import type { ItemStatus } from '@/types';
import { NudgeStrip } from './NudgeStrip';

// What the layout read, for whoever on the page shows it.
interface Box { nudges: Nudge[]; ready: boolean; opened: string | null }
let box: Box = { nudges: [], ready: false, opened: null };
const EMPTY = box;
const listeners = new Set<() => void>();
const set = (next: Partial<Box>) => {
  box = { ...box, ...next };
  listeners.forEach((tell) => tell());
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
const useBox = () => useSyncExternalStore(subscribe, () => box, () => EMPTY);
/** False until the nudges table is in the database. */
export const useNudgesReady = () => useBox().ready;

/** One pop-up per visit: the others wait on Home instead of queueing up in your face. */
let popped = false;

const seenKey = (userId: string) => `fa:nudges-seen:${userId}`;
function readSeen(userId: string): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(seenKey(userId)) ?? '[]');
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

/** On every page: a new nudge opens by itself, once. Closed without an answer it waits on Home. */
export function NudgeInbox({ nudges, ready, userId }: { nudges: Nudge[]; ready: boolean; userId: string }) {
  useEffect(() => set({ nudges, ready }), [nudges, ready]);
  const { opened, nudges: list } = useBox();

  useEffect(() => {
    if (opened || popped) return;
    const timer = setTimeout(() => {
      const seen = readSeen(userId);
      const next = current(list, new Date()).find((i) => i.status === 'open' && !seen.includes(i.id));
      // Never over something you are doing: a sheet, or a field you are writing in.
      if (!next || document.querySelector('[role="dialog"]') || document.activeElement?.matches('input, textarea')) return;
      try {
        localStorage.setItem(seenKey(userId), JSON.stringify([next.id, ...seen].slice(0, 100)));
      } catch {
        return; // It would come back at every page.
      }
      popped = true;
      set({ opened: next.id });
    }, 900);
    return () => clearTimeout(timer);
  }, [list, opened, userId]);

  return <NudgeSheet nudge={list.find((i) => i.id === opened) ?? null} />;
}

/** On Home: what is waiting for an answer, and what you said yes to. */
export function NudgeReminders() {
  const { nudges } = useBox();
  const list = useMemo(() => current(nudges, new Date()), [nudges]);
  if (list.length === 0) return null;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-stone-50">From your friends</h2>
        <p className="text-[13px] text-stone-400">Tap one to answer, or to see what you agreed</p>
      </div>
      <ul className="grid gap-3 lg:grid-cols-2">
        {list.map((i) => (
          <li key={i.id}><NudgeStrip nudge={i} onOpen={() => set({ opened: i.id })} /></li>
        ))}
      </ul>
    </section>
  );
}

function NudgeSheet({ nudge }: { nudge: Nudge | null }) {
  // Keep the last one on screen while the sheet leaves.
  const [shown, setShown] = useState(nudge);
  if (nudge && nudge !== shown) setShown(nudge);
  const close = () => set({ opened: null });
  return (
    <Dialog open={!!nudge} onOpenChange={(open) => !open && close()}>
      <DialogSheetContent open={!!nudge} onDismiss={close} aria-describedby={undefined} className="md:w-[min(36rem,calc(100vw-4rem))]">
        {shown && <SheetInside key={shown.id} nudge={shown} onClose={close} />}
      </DialogSheetContent>
    </Dialog>
  );
}

/** The database gives the same two weeks (answer_nudge). */
const ANSWERED_DAYS = 14;

/** What happens, step by step, with the marks the groups use for where somebody is. */
function NudgePath({ nudge: i, day, trade }: { nudge: Nudge; day?: string; trade?: NudgeWork }) {
  const yes = i.status === 'accepted';
  const now = new Date();
  const until = i.due ?? (i.kind === 'together' ? day : dayOf(new Date(now.getTime() + ANSWERED_DAYS * 86_400_000)));
  const when = until ? dayName(until, now) : '';
  const other = trade ?? i.offers[0];
  const [me, them] = i.sent ? [other, i.work] : [i.work, other];
  const end =
    i.kind === 'together'
      ? `You ${verb(i.work.type)} it together`
      : i.kind === 'swap' && me && them
        ? `You ${verb(me.type)} ${me.title}, ${i.friend} ${verbs(them.type)} ${them.title}`
        : `You ${verb(i.work.type)} it, then mark it finished`;
  const steps: { mark: ItemStatus; title: string; text: string }[] = [
    { mark: 'completed', title: i.sent ? `You asked ${i.friend}` : `${i.friend} asked you`, text: 'Only the two of you can see this' },
    i.sent
      ? { mark: 'completed', title: `${i.friend} said yes`, text: 'So it is on for both of you' }
      : { mark: yes ? 'completed' : 'plan_to_consume', title: yes ? 'You said yes' : 'You say yes', text: yes ? `${i.friend} has been told` : `${i.friend} gets told. “Not now” stays with you` },
    { mark: yes ? 'consuming' : 'plan_to_consume', title: i.kind === 'together' ? when.replace(/^./, (c) => c.toUpperCase()) : `By ${when}`, text: `${end}. It waits on Home until then` },
  ];
  return (
    <ol className="relative mt-6 border-t border-white/10 pt-5" aria-live="polite">
      {steps.map((s, n) => (
        <li key={n} className="relative flex gap-3 pb-4 last:pb-0">
          {n < steps.length - 1 && <span aria-hidden className={`absolute bottom-0 left-[11px] top-7 w-0.5 rounded-full transition-colors duration-500 ${steps[n + 1].mark === 'plan_to_consume' ? 'bg-white/15' : 'bg-[#22c55e]/60'}`} />}
          <StatusMark status={s.mark} size={24} className="shrink-0" />
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold leading-6 text-stone-50">{s.title}</span>
            <span className="block text-[13.5px] leading-snug text-stone-300">{s.text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function SheetInside({ nudge: i, onClose }: { nudge: Nudge; onClose: () => void }) {
  const { toast } = useToast();
  const [day, setDay] = useState(i.days.find((d) => d >= dayOf(new Date())) ?? i.days[0]);
  const [trade, setTrade] = useState(i.offers[0]);
  const [saving, setSaving] = useState(false);
  const open = i.status === 'open';
  const mine = i.sent && i.kind === 'swap' ? i.offers[0] ?? i.work : i.work;

  async function answer(what: 'accept' | 'decline' | 'done') {
    if (blockedOffline(toast)) return;
    setSaving(true);
    const { error } = await answerNudge(i.id, what, i.kind === 'together' ? day : undefined, i.kind === 'swap' ? trade?.id : undefined).catch(() => ({ error: 'Could not save. Try again.' }));
    setSaving(false);
    if (error) return void toast({ message: error, tone: 'destructive' });
    if (what === 'accept') {
      // The sheet stays: the mark beside "You say yes" turns into a tick, and it says until when.
      const due = i.kind === 'together' ? day : dayOf(new Date(Date.now() + ANSWERED_DAYS * 86_400_000));
      set({ nudges: box.nudges.map((x) => (x.id === i.id ? { ...x, status: 'accepted', due, offers: trade ? [trade] : [] } : x)) });
      return;
    }
    onClose();
    set({ nudges: box.nudges.filter((x) => x.id !== i.id) });
    if (what === 'decline') toast({ message: open ? `Off your list. ${i.friend} is not told.` : `Let go. ${i.friend} is not told.` });
  }

  return (
    <>
      <DialogSheetHeader>
        <DialogTitle>{open ? `${i.friend} nudged you` : i.sent ? `${i.friend} said yes` : `You said yes to ${i.friend}`}</DialogTitle>
      </DialogSheetHeader>
      <DialogSheetBody>
        {/* The card itself, and it follows what you pick below. */}
        <NudgeStrip bare nudge={{ ...i, days: day ? [day] : i.days, offers: trade ? [trade] : i.offers }} />
        {open && i.kind === 'together' && i.days.length > 1 && (
          <div role="group" aria-label="Which evening?" className="mt-5 space-y-2">
            <p className="text-[13px] text-stone-300">Which evening?</p>
            <div className="flex flex-wrap gap-2">{i.days.map((d) => <ChoiceChip key={d} on={d === day} onPress={() => setDay(d)}>{dayName(d, new Date()).replace(/^./, (c) => c.toUpperCase())}</ChoiceChip>)}</div>
          </div>
        )}
        {open && i.kind === 'swap' && i.offers.length > 1 && (
          <div role="group" aria-label={`Pick what ${i.friend} gets`} className="mt-5 space-y-2">
            <p className="text-[13px] text-stone-300">Pick what {i.friend} gets</p>
            <ul className="flex gap-2">
              {i.offers.map((o) => (
                <li key={o.id} className="w-16"><PosterChoice work={o} on={o === trade} onPress={() => setTrade(o)} /></li>
              ))}
            </ul>
          </div>
        )}
        <NudgePath nudge={i} day={day} trade={trade} />
      </DialogSheetBody>
      <DialogSheetFooter className="pt-3 md:pb-4">
        {open ? (
          <>
            <Button variant="ghost" size="lg" disabled={saving} onClick={() => void answer('decline')}>Not now</Button>
            <Button size="lg" disabled={saving} onClick={() => void answer('accept')}>{i.kind === 'swap' ? 'Deal' : 'I’m in'}</Button>
          </>
        ) : (
          <>
            {!i.sent && <Button variant="ghost" size="lg" disabled={saving} onClick={() => void answer('decline')}>Let it go</Button>}
            {i.href ? (
              <Button asChild size="lg"><Link href={i.href} onClick={onClose}>Open {mine.title.length < 22 ? mine.title : 'the title'}</Link></Button>
            ) : (
              !i.sent && <Button size="lg" disabled={saving} onClick={() => void answer('done')}>I {verbed(i.work.type)} it</Button>
            )}
          </>
        )}
      </DialogSheetFooter>
    </>
  );
}

export function PosterChoice({ work, on, onPress }: { work: { title: string; image: string | null }; on: boolean; onPress: () => void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={work.title} title={work.title} onClick={onPress} className="block aspect-[2/3] w-full cursor-pointer overflow-hidden rounded-[var(--radius-sm)] bg-stone-800 opacity-60 transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/80 aria-pressed:opacity-100 aria-pressed:ring-2 aria-pressed:ring-warn-200">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {work.image ? <img src={work.image} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center p-1 text-[10px] text-stone-300">{work.title}</span>}
    </button>
  );
}
