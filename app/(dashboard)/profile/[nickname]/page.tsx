import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { ProfileContent } from '@/components/features/profile/ProfileContent';
import { ProfileInsights } from '@/components/features/profile/ProfileInsights';
import { InsightsSkeleton } from '@/components/features/profile/InsightsSkeleton';
import { favouriteCinemas } from '@/lib/favouriteCinemas';
import { profileStats, tasteTwin, type StatTitle, type StatusRow } from '@/lib/profileStats';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { Skeleton } from '@/components/ui/skeleton';

const TITLE = 'media_items!inner(id, group_id, title, type, genre, metadata, image_url, external_id)';

type Db = Awaited<ReturnType<typeof createClient>>;

async function loadInsights(supabase: Db, profileId: string, isOwnProfile: boolean) {
  // Row-level security already limits every read below to groups the viewer may see.
  const statusSelect = `user_id, status, rating, profiles(nickname), ${TITLE}`;
  const [{ data: finishedRows }, { data: statusRows }, { data: ratedRows }, cinemas, { data: following }] =
    await Promise.all([
      fetchAll((from, to) =>
        supabase.from('consumption_records').select(`consumed_at, ${TITLE}`).eq('user_id', profileId)
          .order('consumed_at', { ascending: false }).order('id').range(from, to)
      ),
      fetchAll((from, to) =>
        supabase.from('item_statuses').select(statusSelect).eq('user_id', profileId).or('rating.not.is.null,status.eq.consuming')
          .order('updated_at', { ascending: false }).order('id').range(from, to)
      ),
      // Everyone's stars, to find whose agree with yours.
      isOwnProfile
        ? fetchAll((from, to) => supabase.from('item_statuses').select(statusSelect).not('rating', 'is', null).order('id').range(from, to))
        : { data: [] },
      isOwnProfile ? favouriteCinemas(supabase) : [],
      isOwnProfile
        ? supabase.from('favourite_people').select('person_id, name, photo').order('created_at', { ascending: false }).limit(30)
        : { data: [] },
    ]);

  type Joined = Omit<StatusRow, 'item' | 'nickname'> & { media_items: StatTitle; profiles: { nickname: string } | null };
  const toStatus = (rows: unknown[]): StatusRow[] =>
    (rows as Joined[]).map(({ media_items, profiles, ...r }) => ({ ...r, nickname: profiles?.nickname ?? null, item: media_items }));
  const stats = profileStats(
    (finishedRows as unknown as Array<{ consumed_at: string; media_items: StatTitle }>).map((r) => ({ consumed_at: r.consumed_at, item: r.media_items })),
    toStatus(statusRows)
  );
  return { stats, cinemas, following: following ?? [], twin: isOwnProfile ? tasteTwin(profileId, toStatus(ratedRows)) : null };
}
type InsightsPromise = { insights: ReturnType<typeof loadInsights> };

const Consumed = async ({ insights }: InsightsPromise) => (await insights).stats.total;
const Insights = async ({ insights, ...rest }: InsightsPromise & { isOwnProfile: boolean; nickname: string }) => <ProfileInsights {...rest} {...await insights} />;

interface Props {
  params: Promise<{ nickname: string }>;
}

export default async function ProfilePage({ params }: Props) {
  const { nickname } = await params;

  const supabase = await createClient();
  const user = await getUser();

  if (!user) redirect('/login');

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, nickname, created_at')
    .eq('nickname', nickname)
    .single();

  if (!profile) notFound();

  const isOwnProfile = user.id === profile.id;

  // Everything they finished and rated, with its title: the long read. Started
  // now, awaited only by the parts that show it.
  const insights = loadInsights(supabase, profile.id, isOwnProfile);

  const { data: memberships } = await supabase
    .from('group_members')
    .select('role, groups(id, name, description, visibility, created_at)')
    .eq('user_id', profile.id);

  // Item counts per group the user belongs to
  const groupIds = (memberships ?? []).map((m) => (m.groups as unknown as { id: string })?.id).filter(Boolean);
  const { data: itemCountRows } = groupIds.length
    ? await fetchAll((from, to) => supabase.from('media_items').select('group_id').in('group_id', groupIds).order('id').range(from, to))
    : { data: [] as Array<{ group_id: string }> };

  const itemCountMap = new Map<string, number>();
  for (const row of itemCountRows ?? []) {
    itemCountMap.set(row.group_id, (itemCountMap.get(row.group_id) ?? 0) + 1);
  }

  type GroupEntry = {
    id: string;
    name: string;
    description: string | null;
    visibility: string;
    created_at: string;
    role: string;
    itemCount: number;
  };

  const allGroups: GroupEntry[] = (memberships ?? [])
    .map((m) => {
      if (!m.groups) return null;
      const g = m.groups as unknown as { id: string; name: string; description: string | null; visibility: string; created_at: string };
      return {
        ...g,
        role: m.role as string,
        itemCount: itemCountMap.get(g.id) ?? 0,
      };
    })
    .filter((g): g is GroupEntry => !!g);

  const visibleGroups = allGroups.filter(
    (g) => isOwnProfile || g.visibility === 'public'
  );

  const ownedCount = allGroups.filter((g) => g.role === 'owner').length;

  return (
    <ProfileContent
      profile={profile}
      isOwnProfile={isOwnProfile}
      visibleGroups={visibleGroups}
      ownedCount={ownedCount}
      consumedCount={<Suspense fallback={<Skeleton className="my-1 h-6 w-10" />}><Consumed insights={insights} /></Suspense>}
    >
      <Suspense fallback={<InsightsSkeleton />}>
        <Insights insights={insights} isOwnProfile={isOwnProfile} nickname={profile.nickname} />
      </Suspense>
    </ProfileContent>
  );
}
