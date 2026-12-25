// The reader's own edition of the news: the shared wire (lib/news.ts), tied to
// the titles in their groups and the people they follow. Per request: two small
// database reads; the feeds themselves are on the shared cache.

import { cache } from 'react';
import { createClient, getUser } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetchAll';
import { news, pickLead, relate, topics } from '@/lib/news';

interface TitleRow {
  id: string;
  title: string;
  type: string;
  group_id: string;
  groups: { name: string; group_members: { user_id: string }[] };
}

export const loadDispatch = cache(async () => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const [items, { data: rows }, { data: people }] = await Promise.all([
    news(),
    // Joined through membership: a public group you only look at is not yours.
    fetchAll<TitleRow>((from, to) =>
      supabase
        .from('media_items')
        .select('id, title, type, group_id, groups!inner(name, group_members!inner(user_id))')
        .eq('groups.group_members.user_id', user.id)
        .order('id')
        .range(from, to)
        .returns<TitleRow[]>()
    ),
    supabase.from('favourite_people').select('person_id, name').eq('user_id', user.id).limit(200),
  ]);

  const stories = relate(
    items,
    rows.map((r) => ({ id: r.id, title: r.title, type: r.type, group_id: r.group_id, group: r.groups.name })),
    (people ?? []).map((p) => ({ id: p.person_id, name: p.name }))
  );
  const hot = topics(items);
  return { stories, hot, lead: pickLead(stories, hot), now: Date.now() };
});
