import { createClient } from '@/lib/supabase/server';
import type { JoinRequestStatus } from '@/types';
import { DiscoverList } from './DiscoverList';

interface Row {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  owner_id: string;
  owner: { nickname: string } | null;
  members: { count: number }[];
  titles: { count: number }[];
  covers: { image_url: string }[];
}

/**
 * Public groups you are not in. Two queries: Postgres does the counting and
 * hands back five covers per group, instead of every title of every group.
 */
export async function PublicGroups({ userId, joinedIds }: { userId: string; joinedIds: string[] }) {
  const supabase = await createClient();
  const [{ data: rows, error }, { data: requests }] = await Promise.all([
    supabase
      .from('groups')
      .select(
        'id, name, description, created_at, owner_id, owner:profiles!groups_owner_id_fkey(nickname), ' +
          'members:group_members(count), titles:media_items(count), covers:media_items(image_url)'
      )
      .eq('visibility', 'public')
      .not('covers.image_url', 'is', null)
      .order('created_at', { referencedTable: 'covers', ascending: false })
      .limit(5, { referencedTable: 'covers' })
      .order('created_at', { ascending: false })
      // ponytail: popularity is ranked among the 200 newest public groups; rank in SQL past that.
      .limit(200)
      .returns<Row[]>(),
    supabase.from('group_join_requests').select('group_id, status').eq('user_id', userId),
  ]);
  if (error) {
    console.error('public groups:', error.message);
    return null;
  }

  const status = new Map((requests ?? []).map((r) => [r.group_id as string, r.status as JoinRequestStatus]));
  const joined = new Set(joinedIds);
  const groups = (rows ?? [])
    .filter((g) => !joined.has(g.id))
    .map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      created_at: g.created_at,
      owner_id: g.owner_id,
      ownerNickname: g.owner?.nickname ?? null,
      memberCount: g.members[0]?.count ?? 0,
      itemCount: g.titles[0]?.count ?? 0,
      isMember: false,
      requestStatus: status.get(g.id) ?? null,
      covers: g.covers.map((c) => c.image_url),
    }));
  return <DiscoverList groups={groups} isAuthenticated />;
}
