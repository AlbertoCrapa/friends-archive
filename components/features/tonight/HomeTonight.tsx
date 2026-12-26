import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { genresOf, pool, type TonightItem } from '@/lib/tonight';
import { TonightWidget } from './TonightWidget';

// ponytail: Home carries at most this many per group; the group page has them all.
// Enough that a genre picked here still has something to show.
const PER_GROUP = 150;

export async function HomeTonight({ groups }: { groups: { id: string; name: string }[] }) {
  if (groups.length === 0) return null;
  const supabase = await createClient();
  const ids = groups.map((g) => g.id);
  const [items, seen, passed, { data: roster }] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from('media_items')
        .select('id, group_id, title, type, genre, external_id, image_url, added_by, created_at, minutes:metadata->duration_minutes')
        .in('group_id', ids)
        .in('type', ['movie', 'tv_series'])
        .order('id')
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase.from('consumption_records').select('media_item_id, user_id, media_items!inner(group_id)').in('media_items.group_id', ids).order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      supabase.from('item_statuses').select('media_item_id, user_id, media_items!inner(group_id)').eq('status', 'not_interested').in('media_items.group_id', ids).order('id').range(from, to)
    ),
    supabase.from('group_members').select('group_id, user_id, profiles(nickname)').in('group_id', ids),
  ]);
  // Without these it would suggest films people have already seen.
  if (items.error || seen.error || passed.error || !roster) return null;

  const out = new Map<string, string[]>();
  for (const r of [...seen.data, ...passed.data]) out.set(r.media_item_id, [...(out.get(r.media_item_id) ?? []), r.user_id]);

  const ready = groups.flatMap((g) => {
    const members = roster
      .filter((r) => r.group_id === g.id)
      .map((r) => ({ id: r.user_id as string, nickname: (r.profiles as unknown as { nickname: string } | null)?.nickname ?? 'Member' }));
    const mine = items.data.filter((i) => i.group_id === g.id).map((i): TonightItem => ({
      id: i.id,
      title: i.title,
      type: i.type,
      external_id: i.external_id,
      image_url: i.image_url,
      added_by: i.added_by,
      created_at: i.created_at,
      minutes: typeof i.minutes === 'number' ? i.minutes : null,
      genres: genresOf(i.genre),
      out: out.get(i.id) ?? [],
    }));
    // What everyone can watch comes first, then what only some can.
    const forAll = pool(mine, members.map((m) => m.id));
    const kept = new Set(forAll);
    const list = [...forAll, ...pool(mine, []).filter((i) => !kept.has(i) && members.some((m) => !i.out.includes(m.id)))].slice(0, PER_GROUP);
    return list.length ? [{ id: g.id, name: g.name, members, items: list, open: forAll.length }] : [];
  });
  if (ready.length === 0) return null;
  // Open on the group with the most to choose from.
  ready.sort((a, b) => b.open - a.open);
  return <TonightWidget groups={ready.map(({ open: _open, ...g }) => g)} />;
}
