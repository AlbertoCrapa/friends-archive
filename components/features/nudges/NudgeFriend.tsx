'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogSheetBody, DialogSheetContent, DialogSheetFooter, DialogSheetHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ChoiceChip } from '@/components/micro/ChoiceChip';
import { sendNudge } from '@/app/actions/nudges';
import { createClient } from '@/lib/supabase/client';
import { blockedOffline } from '@/lib/offline';
import { SOMEDAY, canTone, dayName, dayOf, toneOf, TONES, verb, type NudgeKind, type NudgeTarget, type NudgeTone, type NudgeWork } from '@/lib/nudges';
import { NudgeStrip } from './NudgeStrip';
import { PosterChoice } from './NudgeInbox';

const KINDS: { value: NudgeKind; label: string; what: string; lines: string[] }[] = [
  { value: 'for', label: 'For you', what: 'You think they would love it', lines: ['The ending is so you', 'Trust me on this one'] },
  { value: 'together', label: 'Together', what: 'Offer some evenings, or leave it open', lines: ['Big screen, my place', 'I bring the popcorn'] },
  { value: 'swap', label: 'Swap', what: 'They take this, you take one back', lines: ['Fair is fair', 'You will thank me'] },
  { value: 'forgotten', label: 'Reminder', what: 'It has been on the list too long', lines: ['It misses you', 'This weekend?'] },
];
interface Circle { id: string; name: string; people: { id: string; nickname: string }[] }
type Offer = NudgeWork & { id: string };
const MAX_OFFERS = 3;
const MAX_DAYS = 5;

/** From any title: ask one friend, several, or whole groups. */
export function NudgeFriend({ item, userId, nickname, open, onClose }: { item: NudgeTarget; userId: string; nickname: string | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogSheetContent open={open} onDismiss={onClose} aria-describedby={undefined} className="md:w-[min(60rem,calc(100vw-4rem))]">
        <Form item={item} userId={userId} nickname={nickname} onClose={onClose} />
      </DialogSheetContent>
    </Dialog>
  );
}

const toggle = (list: string[], id: string, max = 50) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(-max));

function Form({ item, userId, nickname, onClose }: { item: NudgeTarget; userId: string; nickname: string | null; onClose: () => void }) {
  const { toast } = useToast();
  const [kind, setKind] = useState<NudgeKind>('for');
  const [circles, setCircles] = useState<Circle[] | null>(null);
  const [to, setTo] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [tone, setTone] = useState<NudgeTone | null>(null);
  const [days, setDays] = useState<string[]>([]);
  const [mine, setMine] = useState<Offer[] | null>(null);
  const [offers, setOffers] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  // Read when the form opens: most visits to a title never send anything.
  useEffect(() => {
    let alive = true;
    void createClient().from('group_members').select('group_id, user_id, groups(name), profiles(nickname)').then(({ data }) => {
      if (!alive) return;
      const byGroup = new Map<string, Circle & { in: boolean }>();
      for (const row of data ?? []) {
        const c: Circle & { in: boolean } = byGroup.get(row.group_id) ?? { id: row.group_id, name: (row.groups as unknown as { name: string } | null)?.name ?? '', people: [], in: false };
        if (row.user_id === userId) c.in = true;
        else c.people.push({ id: row.user_id, nickname: (row.profiles as unknown as { nickname: string } | null)?.nickname ?? 'Member' });
        byGroup.set(row.group_id, c);
      }
      // Members of public groups can be read by anyone: only the groups you are in count.
      setCircles([...byGroup.values()].filter((c) => c.in && c.people.length > 0).sort((a, b) => Number(b.id === item.groupId) - Number(a.id === item.groupId)));
    });
    return () => void (alive = false);
  }, [item.groupId, userId]);

  // What you can offer back: this group's titles, or those of all your groups.
  const from = item.groupId ?? circles?.map((c) => c.id).join(',');
  useEffect(() => {
    if (kind !== 'swap' || mine || from === undefined) return;
    let alive = true;
    const supabase = createClient();
    void Promise.all([
      supabase.from('media_items').select('id, title, type, image_url, external_id').in('group_id', from.split(',').filter(Boolean)).order('created_at', { ascending: false }).limit(120),
      supabase.from('consumption_records').select('media_item_id').eq('user_id', userId),
    ]).then(([{ data: rows }, { data: done }]) => {
      const finished = new Set((done ?? []).map((d) => d.media_item_id));
      const same = (r: { id: string; external_id: string | null }) => r.id === item.id || (!!r.external_id && r.external_id === item.external_id);
      // The same film can be in two of your groups.
      const once = new Map((rows ?? []).filter((r) => !finished.has(r.id) && !same(r)).map((r) => [r.external_id ?? r.id, r]));
      if (alive) setMine([...once.values()].slice(0, 30).map((r) => ({ id: r.id, title: r.title, type: r.type, image: r.image_url })));
    });
    return () => void (alive = false);
  }, [kind, mine, from, item.id, item.external_id, userId]);

  const what = KINDS.find((k) => k.value === kind)!;
  const people = [...new Map((circles ?? []).flatMap((c) => c.people).map((p) => [p.id, p])).values()];
  const now = new Date();
  const evenings = Array.from({ length: 14 }, (_, i) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  const picked = offers.flatMap((id) => mine?.find((m) => m.id === id) ?? []);
  const sortedDays = [...days].sort();
  const missing = to.length === 0 ? 'Choose a friend' : kind === 'swap' && offers.length === 0 ? 'Choose what you offer' : null;

  async function send() {
    if (missing || blockedOffline(toast)) return;
    setSending(true);
    const { sent, error } = await sendNudge({ about: item, to, kind, note, days: kind === 'together' ? sortedDays : [], offers: kind === 'swap' ? offers : [], tone: canTone(kind) ? tone : null }).catch(() => ({ sent: 0, error: 'Could not send. Try again.' }));
    setSending(false);
    if (error) return void toast({ message: error, tone: 'destructive' });
    // Why somebody was left out is never said: it could be that they said no.
    const rest = 'have finished it, or had a nudge from you lately. Give them a few days.';
    toast(
      sent === 0
        ? { message: `Not sent: they ${rest}` }
        : { tone: 'success', message: sent < to.length ? `Sent to ${sent}. The others ${rest}` : sent === 1 ? 'Sent. You will hear if it’s a yes.' : `Sent to ${sent} friends. You will hear every yes.` },
    );
    if (sent > 0) onClose();
  }

  return (
    <>
      <DialogSheetHeader><DialogTitle>Nudge a friend</DialogTitle></DialogSheetHeader>
      <DialogSheetBody className="grid content-start gap-7 pb-8 md:grid-cols-2 md:gap-9 md:py-6">
        {/* The card you are making: every choice shows on it at once. */}
        <div className="min-w-0 space-y-5 md:sticky md:top-0 md:self-start">
          <div className="space-y-2">
            <p className="text-[13px] text-stone-300">What they will see</p>
            <NudgeStrip
              bare
              nudge={{
                id: 'draft', kind, status: 'open', friend: nickname ?? 'You', sent: false, note: note.trim() || null, tone, due: null, href: null, created_at: now.toISOString(),
                work: item,
                days: kind === 'together' ? sortedDays : [],
                offers: picked.length ? picked : [{ title: '…', type: item.type, image: null }],
              }}
            />
          </div>
          {canTone(kind) && (
            <div role="group" aria-label="Background" className="flex items-center gap-1">
              <span className="mr-2 text-[13px] text-stone-300" aria-hidden>Background</span>
              {TONES.map((t) => {
                const on = toneOf(kind, tone) === t;
                return (
                  <button key={t} type="button" aria-label={t.replace(/^./, (c) => c.toUpperCase())} aria-pressed={on} onClick={() => setTone(t)} className="group grid h-11 w-11 cursor-pointer place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/80">
                    <span data-look={t} className="nudge-tone h-8 w-8 rounded-full ring-1 ring-white/20 transition-transform duration-200 group-hover:scale-110 group-aria-pressed:scale-110 group-aria-pressed:ring-2 group-aria-pressed:ring-stone-50" />
                  </button>
                );
              })}
            </div>
          )}
          <div className="space-y-2">
            <Input aria-label="Your line" placeholder="Add a line (optional)" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {what.lines.map((line) => (
                <Button key={line} type="button" variant="ghost" size="sm" className="min-h-10 border border-dashed border-white/15 text-stone-300" onClick={() => setNote(line)}>{line}</Button>
              ))}
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-6">
          <div role="group" aria-label="Kind of nudge" className={`grid gap-2 ${item.id ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {/* A reminder is about a list, and this title may be in none. */}
            {KINDS.filter((k) => item.id || k.value !== 'forgotten').map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => setKind(k.value)}
                className="group flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-[var(--radius-md)] border border-white/[0.08] bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/80 aria-pressed:border-stone-50/80 aria-pressed:bg-white/10"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/nudges/tile-${k.value}.webp`} alt="" width={52} height={52} className="-ml-1 mb-1 opacity-80 transition duration-300 ease-out group-hover:opacity-100 group-aria-pressed:opacity-100 motion-safe:group-hover:-rotate-6 motion-safe:group-aria-pressed:scale-110" />
                <span className="text-[15px] font-semibold text-stone-50">{k.label}</span>
                <span className="text-[13px] leading-snug text-stone-300">{k.what}</span>
              </button>
            ))}
          </div>
          <div role="group" aria-label="To" className="space-y-2">
            <p className="text-[13px] text-stone-300">Who gets it? Each one sees it privately</p>
            {circles === null ? (
              <Skeleton className="h-10 w-full" />
            ) : people.length === 0 ? (
              <p className="text-[15px] text-stone-300">Nobody else is in your groups yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {people.slice(0, 24).map((p) => <ChoiceChip key={p.id} on={to.includes(p.id)} onPress={() => setTo(toggle(to, p.id))}>{p.nickname}</ChoiceChip>)}
                {circles.filter((c) => c.people.length > 1).map((c) => {
                  const all = c.people.every((p) => to.includes(p.id));
                  const ids = c.people.map((p) => p.id);
                  return <ChoiceChip key={c.id} on={all} onPress={() => setTo(all ? to.filter((x) => !ids.includes(x)) : [...new Set([...to, ...ids])].slice(0, 50))}>{`Everyone in ${c.name}`}</ChoiceChip>;
                })}
              </div>
            )}
          </div>
          {kind === 'together' && (
            <div role="group" aria-label="Evenings" className="space-y-2">
              <p className="text-[13px] text-stone-300">Evenings you can, up to {MAX_DAYS}. Pick none and it says “{SOMEDAY}”</p>
              <div className="flex flex-wrap gap-2">
                {evenings.slice(0, 10).map((d) => <ChoiceChip key={d} on={days.includes(d)} onPress={() => setDays(toggle(days, d, MAX_DAYS))}>{dayName(d, now).replace(/^./, (c) => c.toUpperCase())}</ChoiceChip>)}
              </div>
            </div>
          )}
          {kind === 'swap' && (
            <div role="group" aria-label="What you offer" className="space-y-2">
              <p className="text-[13px] text-stone-300">In return you {verb(item.type)} one of these. Pick up to {MAX_OFFERS}, they choose</p>
              {mine === null ? <Skeleton className="h-24 w-full" /> : mine.length === 0 ? (
                <p className="text-[15px] text-stone-300">You have nothing left to offer: everything in {item.groupId ? 'this group' : 'your groups'} is finished.</p>
              ) : (
                <ul className="grid grid-cols-5 gap-2 p-0.5">
                  {mine.slice(0, 15).map((m) => <li key={m.id}><PosterChoice work={m} on={offers.includes(m.id)} onPress={() => setOffers(toggle(offers, m.id, MAX_OFFERS))} /></li>)}
                </ul>
              )}
            </div>
          )}
          <p className="text-[13px] leading-relaxed text-stone-400">They have two weeks to answer. You only hear a yes, never a “not now”. After that, give each friend a few days before the next one.</p>
        </div>
      </DialogSheetBody>
      <DialogSheetFooter className="pt-3 md:pb-4">
        <Button variant="ghost" size="lg" onClick={onClose}>Cancel</Button>
        <Button size="lg" disabled={!!missing || sending} onClick={() => void send()}>{sending ? 'Sending' : missing ?? (to.length > 1 ? `Send to ${to.length}` : 'Send')}</Button>
      </DialogSheetFooter>
    </>
  );
}
