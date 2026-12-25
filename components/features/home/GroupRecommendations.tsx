import { createClient } from '@/lib/supabase/server';
import { recommendFor } from '@/lib/home';
import { Rail } from '@/components/features/home/Rail';

/** Server component, streamed in under the catalogue so it never delays the list. */
export async function GroupRecommendations({ groupId, groupName, userId }: { groupId: string; groupName: string; userId: string }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('media_items')
    .select('external_id')
    .eq('group_id', groupId)
    .not('external_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(500);
  const works = await recommendFor((data ?? []).map((r) => r.external_id as string));
  return <Rail title="Recommended for this group" works={works} groups={[{ id: groupId, name: groupName }]} userId={userId} />;
}
