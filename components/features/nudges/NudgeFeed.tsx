import { createClient, getUser, myNickname } from '@/lib/supabase/server';
import type { Nudge, NudgeWork } from '@/lib/nudges';
import { NudgeInbox } from './NudgeInbox';

type Place = { id: string; group_id: string } | null;

/** One read per app open, in the layout: the pop-up and the reminders on Home share it. */
export async function NudgeFeed() {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('nudges')
    .select('id, kind, status, sender_id, work, note, tone, days, offers, due, sender_done, created_at, sender:profiles!nudges_sender_id_fkey(nickname), recipient:profiles!nudges_recipient_id_fkey(nickname), item:media_items!nudges_item_id_fkey(id, group_id), trade:media_items!nudges_trade_id_fkey(id, group_id)')
    .in('status', ['open', 'accepted'])
    .order('created_at', { ascending: false })
    .limit(30);

  const nudges = (data ?? []).flatMap((row): Nudge[] => {
    const sent = row.sender_id === user.id;
    // What you sent matters to you again only when you promised something back.
    if (sent && (row.status !== 'accepted' || row.sender_done || (row.kind !== 'together' && row.kind !== 'swap'))) return [];
    const name = (who: unknown) => (who as { nickname: string } | null)?.nickname ?? 'A friend';
    const place = (sent && row.kind === 'swap' ? row.trade : row.item) as unknown as Place;
    return [{
      id: row.id,
      kind: row.kind,
      status: row.status,
      friend: name(sent ? row.recipient : row.sender),
      sent,
      work: row.work as NudgeWork,
      note: row.note,
      tone: row.tone,
      days: row.days ?? [],
      offers: (row.offers ?? []) as NudgeWork[],
      due: row.due,
      created_at: row.created_at,
      href: place ? `/groups/${place.group_id}?item=${place.id}` : null,
    }];
  });
  // Sent from outside a group. If one of yours has the title, the nudge leads there,
  // where finishing and rating it live; if none has, it can be added to one.
  const loose = nudges.filter((i) => !i.sent && !i.href && i.work.external_id);
  const { data: places } = loose.length ? await supabase.from('group_members').select('groups (id, name)').eq('user_id', user.id) : { data: [] };
  const groups = (places ?? []).flatMap((m) => (m.groups as unknown as { id: string; name: string } | null) ?? []);
  if (groups.length) {
    const { data: held } = await supabase.from('media_items').select('id, group_id, external_id').in('external_id', loose.map((i) => i.work.external_id!)).in('group_id', groups.map((g) => g.id));
    for (const i of loose) {
      const at = held?.find((m) => m.external_id === i.work.external_id);
      if (at) i.href = `/groups/${at.group_id}?item=${at.id}`;
    }
  }
  // An error means the table is not there yet: the app then says nothing about nudges.
  return <NudgeInbox nudges={nudges} ready={!error} userId={user.id} nickname={await myNickname()} groups={groups} />;
}
