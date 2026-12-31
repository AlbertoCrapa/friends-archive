import { createClient, getUser } from '@/lib/supabase/server';
import type { Group, GroupRole, MediaType } from '@/types';
import { HomeGroups } from '@/components/features/home/HomeGroups';
import { InstallCard } from '@/components/features/install/InstallApp';
import { OfflineBadge } from '@/components/features/groups/OfflineApp';
import { NudgeReminders } from '@/components/features/nudges/NudgeInbox';
import { SearchDoor } from '@/components/features/search/SearchDoor';
import { Rail } from '@/components/features/home/Rail';
import { NearbyCinemas } from '@/components/features/home/NearbyCinemas';
import { Suspense, type ComponentProps } from 'react';
import { RailSkeleton } from '@/components/features/home/RailSkeleton';
import { comingSoon, inCinemasNow, newGames, newOnStreaming, trendingBooks, trendingSeries, type RailWork } from '@/lib/home';
import { HomeNews, HomeNewsSkeleton } from '@/components/features/news/HomeNews';
import { PublicGroups } from '@/components/features/groups/PublicGroups';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { HomeTonight } from '@/components/features/tonight/HomeTonight';
import { FollowedRail } from '@/components/features/home/FollowedRail';

const emptyTypes = (): Record<MediaType, number> => ({ movie: 0, tv_series: 0, book: 0, video_game: 0 });

type RailProps = Omit<ComponentProps<typeof Rail>, 'works'> & { works: Promise<RailWork[]> };
const Filled = async ({ works, ...rest }: RailProps) => <Rail {...rest} works={await works} />;

/** Each rail waits for its own provider: Open Library asleep is one shelf late, not a late Home. */
const LiveRail = (props: RailProps) => (
  <Suspense fallback={<RailSkeleton title={props.title} variant={props.variant} />}>
    <Filled {...props} />
  </Suspense>
);

export default async function DashboardPage() {
  const supabase = await createClient();
  const user = await getUser();
  // The layout redirects signed-out visitors; pages render alongside it.
  if (!user) return null;
  // Home rails need nothing from the user: start them now, alongside round one.
  // Each is one shared, 6 h-cached call for the whole app (lib/home.ts).
  const [cinema, streaming, games, books, series, soon] = [inCinemasNow(), newOnStreaming(), newGames(), trendingBooks(), trendingSeries(), comingSoon()];

  // TWO ROUNDS: what needs only the user, then what needs their group ids.
  const [{ data: memberships }, { data: subscription }, { data: pendingRows }] = await Promise.all([
    supabase
      .from('group_members')
      .select('role, groups ( id, name, description, visibility, created_at )')
      .eq('user_id', user.id)
      .order('created_at', { referencedTable: 'groups', ascending: false }),
    supabase.from('subscriptions').select('plan, status').eq('user_id', user.id).single(),
    // Groups you have asked to join: name only, their contents aren't yours yet.
    supabase
      .from('group_join_requests')
      .select('id, created_at, groups ( id, name )')
      .eq('user_id', user.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
  ]);

  const groupIds = (memberships ?? []).map((m) => (m.groups as unknown as Group)?.id).filter(Boolean);
  const none = { data: [] as never[] };
  const [{ data: itemRows }, { data: memberRows }] = groupIds.length
    ? await Promise.all([
        fetchAll((from, to) => supabase.from('media_items').select('group_id, type, title, image_url').in('group_id', groupIds).order('created_at', { ascending: false }).order('id').range(from, to)),
        supabase.from('group_members').select('group_id, profiles(nickname)').in('group_id', groupIds),
      ])
    : [none, none];

  const typesByGroup = new Map<string, Record<MediaType, number>>();
  // The same rows, newest first, also dress each card: its covers, its latest title.
  const covers = new Map<string, string[]>();
  const latest = new Map<string, string>();
  for (const row of itemRows ?? []) {
    if (!latest.has(row.group_id)) latest.set(row.group_id, row.title);
    const c = covers.get(row.group_id) ?? [];
    if (row.image_url && c.length < 3) covers.set(row.group_id, [...c, row.image_url]);
    const t = typesByGroup.get(row.group_id) ?? emptyTypes();
    if (row.type in t) t[row.type as MediaType] += 1;
    typesByGroup.set(row.group_id, t);
  }
  const members = new Map<string, string[]>();
  for (const row of memberRows ?? []) {
    const name = (row.profiles as unknown as { nickname: string } | null)?.nickname ?? 'Member';
    members.set(row.group_id, [...(members.get(row.group_id) ?? []), name]);
  }

  const groups = (memberships ?? []).flatMap((m) => {
    const g = m.groups as unknown as Group | null;
    if (!g) return [];
    const typeCounts = typesByGroup.get(g.id) ?? emptyTypes();
    return [{
      id: g.id,
      name: g.name,
      description: g.description ?? null,
      visibility: g.visibility,
      isOwner: (m.role as GroupRole) === 'owner',
      itemCount: Object.values(typeCounts).reduce((a, b) => a + b, 0),
      members: members.get(g.id) ?? [],
      covers: covers.get(g.id) ?? [],
      latest: latest.get(g.id) ?? null,
      typeCounts,
    }];
  });

  const maxOwned = subscription?.plan === 'premium' ? 10 : subscription?.plan === 'enterprise' ? Infinity : 2;
  const atLimit = groups.filter((g) => g.isOwner).length >= maxOwned;
  const pendingGroups = (pendingRows ?? []).flatMap((row) => {
    const g = row.groups as unknown as { id: string; name: string } | null;
    return g ? [{ id: g.id, name: g.name }] : [];
  });

  const railGroups = groups.map((g) => ({ id: g.id, name: g.name }));
  const rail = { groups: railGroups, userId: user.id };

  return (
    <div className="space-y-10">
      {/* Offline here too: the installed app opens on this page. */}
      <OfflineBadge />
      <InstallCard />
      <SearchDoor />
      <NudgeReminders />
      <LiveRail title="In cinemas now" subtitle="Tap a film for showtimes near you" works={cinema} variant="feature" inCinemas {...rail} />
      <HomeGroups groups={groups} pending={pendingGroups} atLimit={atLimit} />
      <Suspense fallback={null}>
        <HomeTonight groups={railGroups} />
      </Suspense>
      <LiveRail title="New on streaming" subtitle="Released in the last months, streaming in Italy" works={streaming} {...rail} />
      <LiveRail title="Coming to cinemas" subtitle="Release dates in Italy" works={soon} dated {...rail} />
      {/* Its own query + person lookups: never hold up the rest of Home. */}
      <Suspense fallback={null}>
        <FollowedRail {...rail} />
      </Suspense>
      <NearbyCinemas />
      <LiveRail title="Top 10 series this week" works={series} variant="ranked" {...rail} />
      {/* Streams in: a slow newsroom must not hold up Home. */}
      <Suspense fallback={<HomeNewsSkeleton />}>
        <HomeNews />
      </Suspense>
      <LiveRail title="New games" subtitle="Out in the last two months" works={games} variant="wide" {...rail} />
      <LiveRail title="Books people are reading" works={books} variant="book" {...rail} />
      {/* The anchor sits outside the Suspense, so /discover links find it at once. */}
      <div id="public-groups" className="scroll-mt-20">
        <Suspense fallback={null}>
          <PublicGroups userId={user.id} joinedIds={groupIds} />
        </Suspense>
      </div>
    </div>
  );
}
