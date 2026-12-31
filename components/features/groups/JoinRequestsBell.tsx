'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { Spinner } from '@/components/ui/spinner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { approveJoinRequest, declineJoinRequest } from '@/app/actions/join-requests';
import { markNotificationsRead } from '@/app/actions/notifications';
import { blockedOffline } from '@/lib/offline';
import { formatRelativeDate } from '@/lib/utils';
import { Bell, Check, X, PartyPopper, Plus, MessageCircle, Trash2, Megaphone } from 'lucide-react';
import type { PendingJoinRequest, AcceptedJoinRequest, ActivityNotification } from '@/types';

interface Props {
  userId: string;
  requests: PendingJoinRequest[];
  accepted?: AcceptedJoinRequest[];
  activity?: ActivityNotification[];
}

const ACTIVITY_ICON = {
  item_added: Plus,
  comment_added: MessageCircle,
  item_deleted: Trash2,
  generic: Megaphone,
} as const;

/** Where a notification leads: the title itself when there is one to open. */
function hrefOf(n: ActivityNotification): string | null {
  if (n.type === 'generic') return n.payload.href ?? null;
  if (!n.group_id) return null;
  const single = n.type === 'comment_added' || (n.type === 'item_added' && (n.payload.count ?? 1) === 1);
  return single && n.payload.item_id ? `/groups/${n.group_id}?item=${n.payload.item_id}` : `/groups/${n.group_id}`;
}

function ActivityText({ n }: { n: ActivityNotification }) {
  const who = <span className="font-medium text-stone-100">{n.actor_nickname ?? 'Someone'}</span>;
  const title = <span className="text-stone-100">{n.payload.item_title}</span>;
  if (n.type === 'generic') {
    return (
      <>
        <span className="font-medium text-stone-100">{n.payload.title}</span>
        {n.payload.body ? <span className="block text-stone-400">{n.payload.body}</span> : null}
      </>
    );
  }
  if (n.type === 'comment_added') {
    return (
      <>
        {who} commented on {title}
        {n.payload.excerpt ? <span className="block truncate text-stone-400">“{n.payload.excerpt}”</span> : null}
      </>
    );
  }
  if (n.type === 'item_deleted') return <>{who} deleted {title}</>;
  const count = n.payload.count ?? 1;
  return count > 1 ? <>{who} added {count} titles, latest {title}</> : <>{who} added {title}</>;
}

/**
 * Notification bell. Shows three kinds of notification:
 *  - pending access requests for groups the current user owns (with inline
 *    approve / decline),
 *  - groups the current user was recently *accepted* into, as a requester, and
 *  - stored activity (public.notifications): titles added, deleted, commented
 *    on, and generic announcements.
 *
 * The number is what arrived since you last opened the bell, of any kind:
 * opening it is enough, nothing has to be clicked. An access request stays in
 * the list until it is answered.
 */
const DISMISSED_ACCEPTED_KEY = 'fa:dismissed-accepted';

function readDismissed(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DISMISSED_ACCEPTED_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function JoinRequestsBell({ userId, requests, accepted = [], activity = [] }: Props) {
  const [isPending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  // Accepted notifications the user has already clicked. Persisted in
  // localStorage so they stay gone across reloads without any DB bookkeeping —
  // the 14-day window in Header.tsx still expires anything left untouched.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  useEffect(() => {
    const validIds = new Set(accepted.map((a) => a.id));
    // Load, then prune ids that have aged out of the window so the list stays small.
    const stored = readDismissed().filter((id) => validIds.has(id));
    setDismissed(new Set(stored));
    try {
      window.localStorage.setItem(DISMISSED_ACCEPTED_KEY, JSON.stringify(stored));
    } catch {
      // Storage unavailable — dismissal just won't persist this session.
    }
  }, [accepted]);

  function dismissAccepted(id: string) {
    setDismissed((prev) => {
      const next = new Set(prev).add(id);
      try {
        window.localStorage.setItem(DISMISSED_ACCEPTED_KEY, JSON.stringify([...next]));
      } catch {
        // Ignore — non-persistent dismissal is still better than nothing.
      }
      return next;
    });
  }

  const visibleAccepted = useMemo(
    () => accepted.filter((a) => !dismissed.has(a.id)),
    [accepted, dismissed],
  );

  // Up to when you have looked, by the server's clock: a refresh that was already
  // on its way, or a page kept on the device, cannot bring the number back.
  // `before` is the time of the visit before this one: the rows newer than it
  // keep their dot while you read. Null until the device has been asked.
  const seenKey = `fa:bell-seen:${userId}`;
  const [seen, setSeen] = useState<{ until: number; before: number } | null>(null);
  useEffect(() => {
    let until = 0;
    try {
      until = Number(window.localStorage.getItem(seenKey)) || 0;
    } catch {
      // Storage unavailable: everything unread counts as new.
    }
    setSeen({ until, before: until });
  }, [seenKey]);

  const arrivals = [
    ...requests.map((r) => r.created_at),
    ...visibleAccepted.map((a) => a.resolved_at),
    ...activity.filter((n) => !n.read_at).map((n) => n.created_at),
  ].map((at) => Date.parse(at));
  const totalCount = seen ? arrivals.filter((at) => at > seen.until).length : 0;

  function onOpenChange(open: boolean) {
    if (!open || !seen) return;
    const until = Math.max(seen.until, ...arrivals);
    setSeen({ until, before: seen.until });
    try {
      window.localStorage.setItem(seenKey, String(until));
    } catch {
      // Ignore: the number is gone for this session.
    }
    // For your other devices.
    if (activity.some((n) => !n.read_at)) void markNotificationsRead().catch(() => null);
  }

  function resolve(action: 'approve' | 'decline', request: PendingJoinRequest) {
    if (blockedOffline(toast)) return;
    setBusyId(request.id);
    setError(null);
    startTransition(async () => {
      const fn = action === 'approve' ? approveJoinRequest : declineJoinRequest;
      const { error: actionError } = await fn(request.id, request.group_id);
      if (actionError) {
        setError(actionError);
      } else {
        // The bell closes itself on a resolved request, so the receipt has to
        // live outside it.
        toast({
          tone: action === 'approve' ? 'success' : 'neutral',
          message: (
            <>
              {action === 'approve' ? 'Approved' : 'Declined'}{' '}
              <b>{request.requester_nickname}</b> for {request.group_name}
            </>
          ),
        });
      }
      setBusyId(null);
    });
  }

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-11 w-11"
          aria-label={`Notifications${totalCount > 0 ? ` (${totalCount} new)` : ''}`}
        >
          <Bell className="h-4 w-4" />
          {totalCount > 0 && (
            <span
              className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 inline-flex items-center justify-center font-mono text-[9px] leading-none text-stone-950"
              style={{ backgroundColor: 'var(--color-accent)' }}
            >
              {totalCount > 9 ? '9+' : totalCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        {arrivals.length === 0 && activity.length === 0 ? (
          <>
            <DropdownMenuLabel>
              <span className="text-stone-400">Notifications</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <p className="px-2 py-4 text-center text-stone-600 text-xs font-mono">
              Nothing new
            </p>
          </>
        ) : (
          <div className="max-h-96 overflow-x-hidden overflow-y-auto wrap-anywhere">
            {activity.length > 0 && (
              <>
                <DropdownMenuLabel>
                  <span className="text-stone-400">Activity</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {activity.map((n) => {
                  const Icon = ACTIVITY_ICON[n.type] ?? Megaphone;
                  const href = hrefOf(n);
                  const body = (
                    <>
                      <Icon className="h-3.5 w-3.5 mt-0.5 shrink-0 text-stone-400" />
                      <p className="min-w-0 flex-1 text-[12px] leading-snug text-stone-300">
                        <ActivityText n={n} />
                        <span className="block text-[11.5px] text-stone-500">
                          {[n.payload.group_name, formatRelativeDate(n.created_at)].filter(Boolean).join(' · ')}
                        </span>
                      </p>
                      {!n.read_at && Date.parse(n.created_at) > (seen?.before ?? 0) && (
                        <span
                          aria-label="New"
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: 'var(--color-accent)' }}
                        />
                      )}
                    </>
                  );
                  const row = 'flex items-start gap-2 px-2 py-2.5 border-b border-stone-800/30 last:border-b-0';
                  return href ? (
                    <Link key={n.id} href={href} className={`${row} hover:bg-stone-800/30 transition-colors`}>
                      {body}
                    </Link>
                  ) : (
                    <div key={n.id} className={row}>
                      {body}
                    </div>
                  );
                })}
              </>
            )}

            {visibleAccepted.length > 0 && (
              <>
                <DropdownMenuLabel>
                  <span className="text-stone-400">Accepted</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {visibleAccepted.map((item) => (
                  <Link
                    key={item.id}
                    href={`/groups/${item.group_id}`}
                    onClick={() => dismissAccepted(item.id)}
                    className="flex items-start gap-2 px-2 py-2.5 border-b border-stone-800/30 last:border-b-0 hover:bg-stone-800/30 transition-colors"
                  >
                    <PartyPopper
                      className="h-3.5 w-3.5 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-accent)' }}
                    />
                    <p className="min-w-0 text-stone-300 text-[11px] font-light leading-snug">
                      <span className="font-mono text-stone-200">{item.approver_nickname}</span>
                      {' accepted you — you’re now part of '}
                      <span className="font-mono text-stone-200">{item.group_name}</span>
                    </p>
                  </Link>
                ))}
              </>
            )}

            {requests.length > 0 && (
              <>
                <DropdownMenuLabel>
                  <span className="text-stone-400">Access requests</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {requests.map((request) => (
                  <div
                    key={request.id}
                    className="flex items-center justify-between gap-2 px-2 py-2.5 border-b border-stone-800/30 last:border-b-0"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-stone-200 text-xs font-mono truncate">
                        {request.requester_nickname}
                      </p>
                      <Link
                        href={`/groups/${request.group_id}`}
                        className="block text-stone-500 text-[11px] font-light truncate hover:text-stone-300 transition-colors"
                      >
                        {request.group_name}
                      </Link>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {busyId === request.id && isPending ? (
                        <Spinner className="h-3.5 w-3.5 mx-2" />
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 text-stone-500 hover:text-emerald-400"
                            onClick={() => resolve('approve', request)}
                            disabled={isPending}
                            aria-label={`Approve ${request.requester_nickname}`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 text-stone-500 hover:text-red-400"
                            onClick={() => resolve('decline', request)}
                            disabled={isPending}
                            aria-label={`Decline ${request.requester_nickname}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
        {error && (
          <p className="px-2 py-2 text-[11px] font-mono" style={{ color: '#e5484d' }}>
            {error}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
