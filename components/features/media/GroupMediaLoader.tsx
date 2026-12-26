import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { GroupMediaSection } from './GroupMediaSection';
import type { ConsumptionRecord, ItemStatus, MediaItemWithDetails, MediaType } from '@/types';

interface Props {
  groupId: string;
  /** Passed down so the send dialog can name the archive titles are leaving. */
  groupName: string;
  userId: string;
  isMember: boolean;
  isOwner: boolean;
  initialActiveType: 'all' | MediaType;
  initialPage: number;
  initialView?: 'list' | 'grid' | 'stats';
}

export async function GroupMediaLoader({
  groupId,
  groupName,
  userId,
  isMember,
  isOwner,
  initialActiveType,
  initialPage,
  initialView = 'list',
}: Props) {
  const supabase = await createClient();

  const [
    { data: currentProfile },
    { data: items },
    { data: memberRows },
  ] = await Promise.all([
    supabase.from('profiles').select('nickname').eq('id', userId).single(),
    fetchAll((from, to) =>
      supabase
        .from('media_items')
        .select('id, group_id, title, type, genre, metadata, added_by, external_id, external_source, external_url, image_url, created_at, updated_at')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
    ),
    supabase.from('group_members').select('user_id, profiles(nickname)').eq('group_id', groupId),
  ]);

  const adderIds = Array.from(new Set((items ?? []).map((item) => item.added_by)));

  // Everything below is asked BY GROUP, through the join, never by a list of item
  // ids: a few hundred uuids overflow the request URL, the call fails, and every
  // status silently reads "Planned".
  const [{ data: adders }, { data: consumptionRows }, { data: statusRows }, { data: optOutRows }] = await Promise.all([
    adderIds.length > 0
      ? supabase.from('profiles').select('id, nickname').in('id', adderIds)
      : Promise.resolve({ data: [] as Array<{ id: string; nickname: string }> }),
    fetchAll((from, to) =>
      supabase
        .from('consumption_records')
        .select('id, media_item_id, user_id, consumed_at, note, created_at, updated_at, profiles(nickname), media_items!inner(group_id)')
        .eq('media_items.group_id', groupId)
        .order('id')
        .range(from, to)
    ),
    // The viewer's OWN per-item statuses and ratings. Missing row = 'plan_to_consume'.
    fetchAll((from, to) =>
      supabase
        .from('item_statuses')
        .select('media_item_id, status, rating, media_items!inner(group_id)')
        .eq('user_id', userId)
        .eq('media_items.group_id', groupId)
        .order('id')
        .range(from, to)
    ),
    // EVERY member's opt-outs ('not_interested'), not just the viewer's. They
    // are the one status that has to be read group-wide: a member who opted out
    // is skipped when deciding whether the whole group finished an item.
    fetchAll((from, to) =>
      supabase
        .from('item_statuses')
        .select('media_item_id, user_id, media_items!inner(group_id)')
        .eq('status', 'not_interested')
        .eq('media_items.group_id', groupId)
        .order('id')
        .range(from, to)
    ),
  ]);

  const consumedSet = new Set(
    (consumptionRows ?? [])
      .filter((row) => row.user_id === userId)
      .map((row) => row.media_item_id)
  );

  const addersById = new Map((adders ?? []).map((adder) => [adder.id, adder.nickname]));
  const consumptionByItemId = new Map<string, ConsumptionRecord[]>();

  for (const row of consumptionRows ?? []) {
    const profileRow = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    const nextRow: ConsumptionRecord = {
      id: row.id,
      media_item_id: row.media_item_id,
      user_id: row.user_id,
      consumed_at: row.consumed_at,
      note: row.note,
      created_at: row.created_at,
      updated_at: row.updated_at,
      profile: profileRow ? { nickname: profileRow.nickname } : undefined,
    };
    const list = consumptionByItemId.get(row.media_item_id) ?? [];
    list.push(nextRow);
    consumptionByItemId.set(row.media_item_id, list);
  }

  const mineByItemId = new Map((statusRows ?? []).map((row) => [row.media_item_id, row]));

  const enrichedItems: MediaItemWithDetails[] = (items ?? []).map((item) => ({
    ...item,
    status: (mineByItemId.get(item.id)?.status as ItemStatus | undefined) ?? 'plan_to_consume',
    rating: mineByItemId.get(item.id)?.rating ?? null,
    added_by_profile: addersById.get(item.added_by)
      ? { nickname: addersById.get(item.added_by)! }
      : undefined,
    consumption_records: consumptionByItemId.get(item.id) ?? [],
  }));

  const memberIds = (memberRows ?? []).map((row) => row.user_id);

  // Nicknames for the stats view. The join can come back as an object or a
  // one-element array depending on how PostgREST resolves the relationship.
  const members = (memberRows ?? []).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return { id: row.user_id, nickname: profile?.nickname ?? 'Member' };
  });

  // itemId -> user_ids that marked it 'not interested'.
  const notInterestedByItem: Record<string, string[]> = {};
  for (const row of optOutRows ?? []) {
    (notInterestedByItem[row.media_item_id] ??= []).push(row.user_id);
  }

  return (
    <GroupMediaSection
      groupId={groupId}
      groupName={groupName}
      userId={userId}
      currentUserNickname={currentProfile?.nickname ?? null}
      isMember={isMember}
      isOwner={isOwner}
      memberIds={memberIds}
      members={members}
      notInterestedByItem={notInterestedByItem}
      initialItems={enrichedItems}
      initialConsumedSet={consumedSet}
      initialActiveType={initialActiveType}
      initialPage={initialPage}
      initialView={initialView}
    />
  );
}
