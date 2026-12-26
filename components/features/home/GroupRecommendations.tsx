import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { REC_SET, recommendFor } from '@/lib/home';
import { Rail } from '@/components/features/home/Rail';

/** Server component, streamed in under the catalogue so it never delays the list. */
export async function GroupRecommendations({ groupId, groupName, userId }: { groupId: string; groupName: string; userId: string }) {
  const supabase = await createClient();
  const [{ data }, { data: rated }] = await Promise.all([
    supabase
      .from('media_items')
      .select('id, external_id, title')
      .eq('group_id', groupId)
      .not('external_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(500),
    fetchAll((from, to) =>
      supabase
        .from('item_statuses')
        .select('media_item_id, rating, media_items!inner(group_id)')
        .eq('media_items.group_id', groupId)
        .not('rating', 'is', null)
        .order('id')
        .range(from, to)
    ),
  ]);
  const ratings = new Map<string, number[]>();
  for (const row of rated) ratings.set(row.media_item_id, [...(ratings.get(row.media_item_id) ?? []), row.rating]);
  const items = (data ?? []).map((row) => ({
    external_id: row.external_id as string,
    title: row.title as string,
    ratings: ratings.get(row.id) ?? [],
  }));
  const works = await recommendFor(items);
  // The rail keeps the order it opened with while titles are added. New stars are
  // the one thing that should redraw it, so they are its key.
  const stars = items.filter((item) => item.ratings.length > 0).map((item) => `${item.external_id}=${item.ratings}`).join(' ');
  const subtitle = works.some((work) => work.because)
    ? 'Led by the titles you rated highest'
    : 'Rate what you finish and this follows your taste';
  return <Rail key={stars} title="Recommended for this group" subtitle={subtitle} works={works} setSize={REC_SET} leaveOnAdd groups={[{ id: groupId, name: groupName }]} userId={userId} />;
}
