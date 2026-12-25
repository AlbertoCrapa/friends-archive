import { createClient } from '@/lib/supabase/server';
import { getPerson, type Credit } from '@/lib/people';
import { Rail, type RailGroup } from '@/components/features/home/Rail';

const DAY = 86_400_000;

/**
 * New and upcoming work of the people you follow: coming soonest first, then
 * the last six months. Person data is on the shared week cache (lib/people).
 */
export async function FollowedRail({ userId, groups }: { userId: string; groups: RailGroup[] }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('favourite_people')
    .select('person_id, name')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(10);
  if (!data?.length) return null;

  const people = await Promise.all(data.map((f) => getPerson(f.person_id)));
  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - 180 * DAY).toISOString().slice(0, 10);
  const seen = new Set<string>();
  const works: Credit[] = [];
  for (const p of people) {
    for (const c of [...(p?.acting ?? []), ...(p?.crew ?? [])]) {
      if (!c.image || !c.when || c.when < since || seen.has(c.external_id)) continue;
      seen.add(c.external_id);
      works.push(c);
    }
  }
  const soon = works.filter((w) => w.when! > today).sort((a, b) => (a.when! < b.when! ? -1 : 1));
  const recent = works.filter((w) => w.when! <= today).sort((a, b) => (a.when! < b.when! ? 1 : -1));
  const names = data.map((f) => f.name);

  return (
    <Rail
      title="From people you follow"
      subtitle={names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')}
      works={[...soon, ...recent].slice(0, 20)}
      groups={groups}
      userId={userId}
      dated
    />
  );
}
