import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient, getUser, myNickname } from '@/lib/supabase/server';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { JoinRequestsBell } from '@/components/features/groups/JoinRequestsBell';
import { Wordmark } from '@/components/layout/Wordmark';
import { HideOnScrollHeader } from '@/components/layout/HideOnScrollHeader';
import { SignOutMenuItem } from '@/components/layout/SignOutMenuItem';
import { claimsAdmin } from '@/lib/admin';
import { Gauge, User } from 'lucide-react';
import type { PendingJoinRequest, AcceptedJoinRequest, ActivityNotification } from '@/types';

// How long an "accepted" notification stays in the bell after the owner
// approves. Derived from resolved_at — there is no read/unread bookkeeping
// (see DATA_MODEL § 6.6), so a time window keeps the list from growing forever.
const ACCEPTED_NOTIFICATION_WINDOW_DAYS = 14;

// The bell shows the newest stored notifications; older ones are still in the
// table, just not worth a scroll.
const ACTIVITY_LIMIT = 30;

async function signOut() {
  'use server';
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

export async function Header() {
  const supabase = await createClient();
  const user = await getUser();

  let nickname: string | null = null;
  let pendingRequests: PendingJoinRequest[] = [];
  let acceptedRequests: AcceptedJoinRequest[] = [];
  let activity: ActivityNotification[] = [];
  let isAdmin = false;
  if (user) {
    const acceptedSince = new Date(
      Date.now() - ACCEPTED_NOTIFICATION_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    // All at once: none of these needs another's answer, and in a row they
    // were four round trips between opening the app and seeing the header.
    const [admin, mine, { data: requestRows }, { data: acceptedRows }, { data: activityRows }] =
      await Promise.all([
        // The only way into /admin from inside the app. Everyone else's menu
        // has no idea the page exists, and the page itself 404s for them. Only
        // a link: the page asks Auth for real before it shows anything.
        claimsAdmin(),
        myNickname(),
        // Owner notifications: pending access requests for groups this user owns
        supabase
          .from('group_join_requests')
          .select('id, group_id, created_at, groups!inner(name, owner_id), profiles!group_join_requests_user_id_fkey(nickname)')
          .eq('status', 'pending')
          .eq('groups.owner_id', user.id)
          .order('created_at', { ascending: false }),
        // Requester notifications: requests of this user that an owner recently
        // approved — "X accepted you, you're now part of the group".
        supabase
          .from('group_join_requests')
          .select('id, group_id, resolved_at, groups!inner(name), profiles!group_join_requests_resolved_by_fkey(nickname)')
          .eq('user_id', user.id)
          .eq('status', 'approved')
          .gte('resolved_at', acceptedSince)
          .order('resolved_at', { ascending: false }),
        // Stored notifications: what the group did while you were away.
        supabase
          .from('notifications')
          .select('id, type, group_id, payload, read_at, created_at, actor:profiles!notifications_actor_id_fkey(nickname)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(ACTIVITY_LIMIT),
      ]);
    isAdmin = admin;
    nickname = mine;

    pendingRequests = (requestRows ?? []).map((row) => {
      const groupRel = row.groups as unknown as { name: string };
      const profileRel = row.profiles as unknown as { nickname: string } | null;
      return {
        id: row.id,
        group_id: row.group_id,
        group_name: groupRel?.name ?? 'Unknown group',
        requester_nickname: profileRel?.nickname ?? 'Unknown user',
        created_at: row.created_at,
      };
    });

    activity = (activityRows ?? []).map((row) => ({
      id: row.id,
      type: row.type as ActivityNotification['type'],
      group_id: row.group_id,
      actor_nickname: (row.actor as unknown as { nickname: string } | null)?.nickname ?? null,
      payload: (row.payload ?? {}) as ActivityNotification['payload'],
      read_at: row.read_at,
      created_at: row.created_at,
    }));

    acceptedRequests = (acceptedRows ?? []).map((row) => {
      const groupRel = row.groups as unknown as { name: string };
      const approverRel = row.profiles as unknown as { nickname: string } | null;
      return {
        id: row.id,
        group_id: row.group_id,
        group_name: groupRel?.name ?? 'Unknown group',
        approver_nickname: approverRel?.nickname ?? 'The owner',
        resolved_at: row.resolved_at as string,
      };
    });
  }

  return (
    <HideOnScrollHeader className="sticky top-0 z-40 border-b border-stone-800/50 bg-stone-950/80 backdrop-blur-sm">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        {/* One mark at every width: the rings are always there and the words
            step aside on a narrow bar, where the nav needs the room. Two
            different logos depending on the viewport is two logos. */}
        <Link href="/dashboard" aria-label="The Friends Archive" className="shrink-0 leading-none">
          <Wordmark compact />
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2">
          <Link href="/dashboard" prefetch className="hidden sm:inline-flex">
            <Button variant="ghost" size="sm">Home</Button>
          </Link>
          <Link href="/search" className="hidden sm:inline-flex">
            <Button variant="ghost" size="sm">Search</Button>
          </Link>
          <Link href="/news" prefetch className="hidden sm:inline-flex">
            <Button variant="ghost" size="sm">News</Button>
          </Link>
          <Link href="/cinemas" prefetch className="hidden sm:inline-flex">
            <Button variant="ghost" size="sm">Cinemas</Button>
          </Link>

          {user && <JoinRequestsBell userId={user.id} requests={pendingRequests} accepted={acceptedRequests} activity={activity} />}

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 min-h-11">
                  <User className="h-3 w-3" />
                  <span className="hidden sm:inline">{nickname ?? 'Account'}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {nickname && (
                  <DropdownMenuItem asChild>
                    <Link href={`/profile/${nickname}`} className="flex items-center gap-2 cursor-pointer">
                      <User className="h-3 w-3" />
                      Profile
                    </Link>
                  </DropdownMenuItem>
                )}
                {isAdmin && (
                  <DropdownMenuItem asChild>
                    <Link href="/admin" className="flex items-center gap-2 cursor-pointer">
                      <Gauge className="h-3 w-3" />
                      Admin
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <SignOutMenuItem action={signOut} />
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link href="/login">
              <Button size="sm">Sign in</Button>
            </Link>
          )}
        </nav>
      </div>
    </HideOnScrollHeader>
  );
}
