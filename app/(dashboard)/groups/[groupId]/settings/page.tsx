import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient, getUser } from '@/lib/supabase/server';
import { GroupSettings } from '@/components/features/groups/GroupSettings';
import { Button } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';
import type { JoinRequestRow, Member } from '@/components/features/groups/GroupSettings';

interface Props {
  params: Promise<{ groupId: string }>;
}

export default async function GroupSettingsPage({ params }: Props) {
  const { groupId } = await params;

  const supabase = await createClient();
  const user = await getUser();

  if (!user) redirect('/login');

  // All at once: the members list also says whether you are one of them.
  const [{ data: group }, { data: members }, { data: requests }] = await Promise.all([
    supabase
      .from('groups')
      .select('id, name, description, visibility, owner_id')
      .eq('id', groupId)
      .single(),
    supabase
      .from('group_members')
      .select('user_id, role, joined_at, profiles(nickname)')
      .eq('group_id', groupId)
      .order('joined_at', { ascending: true }),
    supabase
      .from('group_join_requests')
      .select('id, user_id, created_at, profiles!group_join_requests_user_id_fkey(nickname)')
      .eq('group_id', groupId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true }),
  ]);

  if (!group) notFound();

  // Members can view their group's settings (read-only, with a "leave" action);
  // non-members are bounced back to the group page.
  if (!members?.some((member) => member.user_id === user.id)) redirect(`/groups/${groupId}`);

  // Pending access requests are the owner's business only.
  const isOwner = group.owner_id === user.id;
  const joinRequests = (isOwner ? requests ?? [] : []) as unknown as JoinRequestRow[];

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <Link href={`/groups/${groupId}`} className="inline-flex mb-4">
          <Button variant="ghost" size="sm" className="gap-2">
            <ArrowLeft className="h-4 w-4" />
            Back to group
          </Button>
        </Link>
        <h1 className="font-serif text-3xl text-stone-100">Group settings</h1>
        <p className="text-stone-500 text-sm font-mono mt-1">{group.name}</p>
      </div>
      <GroupSettings
        group={group}
        members={(members ?? []) as unknown as Member[]}
        joinRequests={joinRequests}
        currentUserId={user.id}
        isOwner={isOwner}
      />
    </div>
  );
}
