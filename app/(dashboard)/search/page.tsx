import { createClient, getUser } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { PERSON_KEYS, peopleValue } from '@/lib/utils';
import type { OwnTitle } from '@/lib/search';
import { SearchPage } from '@/components/features/search/SearchPage';

export const metadata = { title: 'Search' };

/** Your own titles come with the page, so typing asks nobody anything. */
export default async function Search() {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const [{ data: memberships }, { data: followed }] = await Promise.all([
    supabase.from('group_members').select('groups (id, name)').eq('user_id', user.id),
    supabase.from('favourite_people').select('person_id, name, photo').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200),
  ]);
  const groups = (memberships ?? []).flatMap((m) => (m.groups as unknown as { id: string; name: string } | null) ?? []);
  const nameOf = new Map(groups.map((g) => [g.id, g.name]));
  const { data: rows } = groups.length
    ? await fetchAll((from, to) =>
        supabase.from('media_items').select('id, group_id, title, type, image_url, external_id, metadata').in('group_id', groups.map((g) => g.id)).order('created_at', { ascending: false }).order('id').range(from, to),
      )
    : { data: [] };

  const own = (rows ?? []).map((r): OwnTitle => ({
    id: r.id,
    title: r.title,
    type: r.type,
    image: r.image_url,
    external_id: r.external_id,
    by: PERSON_KEYS.map((key) => peopleValue(r.metadata, key)).filter(Boolean).join(', '),
    groupId: r.group_id,
    groupName: nameOf.get(r.group_id) ?? '',
  }));

  return <SearchPage own={own} groups={groups} userId={user.id} followed={(followed ?? []).map((p) => ({ id: p.person_id as number, name: p.name as string, photo: p.photo as string | null }))} />;
}
