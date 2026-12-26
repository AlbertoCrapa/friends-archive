import { createClient, myNickname } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { GroupMediaSection } from './GroupMediaSection';
import type { ConsumptionRecord, ItemStatus, MediaItemWithDetails, MediaType } from '@/types';

export type Archive = Awaited<ReturnType<typeof loadArchive>>;

interface Props {
  archive: Promise<Archive>;
  /** The group's roster, which the page has read already. */
  members: { id: string; nickname: string }[];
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

/** Everything the archive is drawn from, in one round: no read here needs another's answer. */
export async function loadArchive(groupId: string, userId: string) {
  const supabase = await createClient();
  // Everything is asked BY GROUP, through the join, never by a list of item
  // ids: a few hundred uuids overflow the request URL, the call fails, and every
  // status silently reads "Planned".
  const [{ data: items }, { data: consumptionRows }, { data: statusRows }, { data: optOutRows }] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from('media_items')
        .select('id, group_id, title, type, genre, metadata, added_by, external_id, external_source, external_url, image_url, created_at, updated_at')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
    ),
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
  return { items, consumptionRows, statusRows, optOutRows };
}

export async function GroupMediaLoader({
  archive,
  members,
  groupId,
  groupName,
  userId,
  isMember,
  isOwner,
  initialActiveType,
  initialPage,
  initialView = 'list',
}: Props) {
  const [{ items, consumptionRows, statusRows, optOutRows }, nickname] = await Promise.all([archive, myNickname()]);

  // Whoever added a title is nearly always still in the group: only the ones who
  // left cost a second read.
  const addersById = new Map(members.map((member) => [member.id, member.nickname]));
  const left = [...new Set(items.map((item) => item.added_by))].filter((id) => !addersById.has(id));
  if (left.length > 0) {
    const { data } = await (await createClient()).from('profiles').select('id, nickname').in('id', left);
    for (const adder of data ?? []) addersById.set(adder.id, adder.nickname);
  }

  const consumedSet = new Set(
    (consumptionRows ?? [])
      .filter((row) => row.user_id === userId)
      .map((row) => row.media_item_id)
  );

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
      currentUserNickname={nickname}
      isMember={isMember}
      isOwner={isOwner}
      memberIds={members.map((member) => member.id)}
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
