// ============================================================================
// /share — where the phone's share sheet lands (manifest `share_target`), and
// what an iOS Shortcut can open by hand: /share?url=<post link>.
//
// A post is added to ONE archive, so this only answers "which one?" and hands
// the link to that group's page as ?share=, where "Add from a post" opens
// itself on it. One group: no question, straight through.
// ============================================================================

import { redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import type { Group } from '@/types';

interface Props {
  searchParams: Promise<{ url?: string; text?: string; title?: string }>;
}

export default async function SharePage({ searchParams }: Props) {
  const { url, text, title } = await searchParams;
  // Instagram and TikTok put the link in `text`, often after a sentence.
  const link = `${url ?? ''} ${text ?? ''} ${title ?? ''}`.match(/https?:\/\/\S+/)?.[0];
  if (!link) redirect('/dashboard');

  // ponytail: signed out, the layout sends you to /login and the link is lost —
  // share again after signing in. Carry it through login if that ever bites.
  const user = await getUser();
  if (!user) redirect('/login');
  const supabase = await createClient();
  const { data: memberships } = await supabase
    .from('group_members')
    .select('groups ( id, name )')
    .eq('user_id', user.id);
  const groups = (memberships ?? [])
    .map((m) => m.groups as unknown as Pick<Group, 'id' | 'name'> | null)
    .filter((g): g is Pick<Group, 'id' | 'name'> => g !== null);

  const target = (id: string) => `/groups/${id}?share=${encodeURIComponent(link)}`;
  if (groups.length === 0) redirect('/dashboard');
  if (groups.length === 1) redirect(target(groups[0].id));

  return (
    <div className="max-w-lg space-y-6">
      <div>
        <h1 className="font-serif text-3xl text-stone-100">Add to which archive?</h1>
        <p className="mt-1 truncate font-mono text-sm text-stone-500">{link}</p>
      </div>
      <ul className="divide-y divide-stone-800/60 border border-stone-800/60">
        {groups.map((g) => (
          <li key={g.id}>
            {/* A plain <a>, on purpose: a client-side <Link> goes through
                PageTransition, which mounts the group page twice (once in the
                leaving frame, once in the arriving one). The dialog takes
                ?share= on the first mount and the second opens on nothing. */}
            <a
              href={target(g.id)}
              className="block px-4 py-3 text-stone-100 transition-colors hover:bg-stone-900"
            >
              {g.name}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
