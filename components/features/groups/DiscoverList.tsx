'use client';

// ============================================================================
// DiscoverList — Home's last section: public groups you are not in, most
// popular first, browsed the way you would browse a shelf.
//
// The old version was a text list: names, then a line of counts. But nothing
// tells you whether you want to join "Tuesday Horror Club" faster than looking
// at what is already on its shelf, so each card here is built out of that
// group's own covers.
// ============================================================================

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { PeekLink } from '@/components/ui/peek-link';
import { motion } from 'framer-motion';
import { BookOpen, Clock, Search, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { GlideSelect } from '@/components/micro/GlideSelect';
import { RequestAccessSubmitButton } from './RequestAccessSubmitButton';
import { requestGroupAccess } from '@/app/actions/join-requests';
import { safeImageUrl } from '@/lib/utils';
import type { JoinRequestStatus } from '@/types';

export interface DiscoverGroup {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  owner_id: string;
  ownerNickname: string | null;
  memberCount: number;
  itemCount: number;
  isMember: boolean;
  /** Current user's access request for this group; null when none exists */
  requestStatus: JoinRequestStatus | null;
  covers: string[];
}

interface Props {
  groups: DiscoverGroup[];
  isAuthenticated: boolean;
}

const EASE = [0.23, 1, 0.32, 1] as const;
const PAGE_SIZE = 6;

type SortKey = 'active' | 'newest' | 'members' | 'items' | 'name';

const SORTERS: Record<SortKey, (a: DiscoverGroup, b: DiscoverGroup) => number> = {
  active: (a, b) => b.itemCount + b.memberCount - (a.itemCount + a.memberCount),
  newest: (a, b) => b.created_at.localeCompare(a.created_at),
  members: (a, b) => b.memberCount - a.memberCount,
  items: (a, b) => b.itemCount - a.itemCount,
  name: (a, b) => a.name.localeCompare(b.name),
};

const SORT_OPTIONS = [
  { value: 'active', label: 'Most popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'members', label: 'Most members' },
  { value: 'items', label: 'Most titles' },
  { value: 'name', label: 'A to Z' },
];

export function DiscoverList({ groups, isAuthenticated }: Props) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('active');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const matchesQuery = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (group: DiscoverGroup) =>
      !q ||
      group.name.toLowerCase().includes(q) ||
      (group.description ?? '').toLowerCase().includes(q) ||
      (group.ownerNickname ?? '').toLowerCase().includes(q);
  }, [query]);

  const filtered = useMemo(
    () =>
      groups
        .filter(matchesQuery)
        .sort(SORTERS[sort]),
    [groups, matchesQuery, sort],
  );

  const visible = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-stone-50">Public groups</h2>
        <p className="text-[13px] text-stone-400">
          {groups.length === 0 ? 'None to join right now. Make one of yours public and it shows up here.' : 'Look inside any of them, ask to join the ones you like'}
        </p>
      </div>

      {groups.length === 0 ? null : (
        <>
          {groups.length > PAGE_SIZE && <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE, delay: 0.08 }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative min-w-0 basis-full sm:max-w-xs sm:flex-1 sm:basis-auto">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <Input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder="Search by name, topic or owner"
                aria-label="Search public groups"
                className="h-9 pl-9 pr-8 text-[13px]"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-[var(--radius-sm)] p-1 text-stone-400 hover:text-stone-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <GlideSelect
              label="Order"
              align="right"
              value={sort}
              onChange={(next) => setSort(next as SortKey)}
              options={SORT_OPTIONS}
            />
          </motion.div>}

          {filtered.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] bg-stone-900 px-8 py-16 text-center border border-white/[0.07]">
              <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-stone-100">
                Nothing matches
              </h2>
              <p className="mt-1 text-[13.5px] text-stone-400">
                Try a shorter search.
              </p>
            </div>
          ) : (
            <>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((group, i) => (
                  <motion.li
                    key={group.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, ease: EASE, delay: Math.min(i * 0.035, 0.28) }}
                  >
                    <DiscoverCard group={group} isAuthenticated={isAuthenticated} />
                  </motion.li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12.5px] text-stone-400">
                  Showing {visible.length} of {filtered.length}
                </p>
                {filtered.length > visibleCount ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                  >
                    Show more
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function DiscoverCard({
  group,
  isAuthenticated,
}: {
  group: DiscoverGroup;
  isAuthenticated: boolean;
}) {
  const covers = group.covers.map(safeImageUrl).filter(Boolean) as string[];

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[var(--radius-lg)] bg-stone-900 border border-white/[0.07] transition-[border-color] duration-[var(--duration-standard)] ease-[var(--ease-standard)] hover:border-white/25">
      <PeekLink href={`/groups/${group.id}`} peek={{ title: group.name, description: group.description, visibility: 'public' }} className="group block">
        <div className="relative h-[78px] overflow-hidden bg-stone-800">
          {covers.length > 0 ? (
            <div className="flex h-full scale-[1.03] opacity-80 transition-[opacity,scale] duration-[var(--duration-drift)] ease-[var(--ease-drift)] group-hover:scale-[1.06] group-hover:opacity-100">
              {covers.map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${src}-${i}`}
                  src={src}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="h-full min-w-0 flex-1 object-cover"
                />
              ))}
            </div>
          ) : null}
          <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-stone-900 via-stone-900/45 to-stone-900/10" />
          {group.isMember ? (
            <span className="absolute right-2 top-2 rounded-[var(--radius-sm)] bg-emerald-500/90 px-1.5 py-0.5 text-[11px] font-semibold text-stone-950">
              Joined
            </span>
          ) : null}
        </div>
      </PeekLink>

      <div className="flex flex-1 flex-col gap-2 p-4 pt-3">
        <PeekLink href={`/groups/${group.id}`} peek={{ title: group.name, description: group.description, visibility: 'public' }} className="group">
          <h3 className="line-clamp-2 text-[16px] font-semibold leading-snug tracking-[-0.02em] text-stone-50 transition-colors group-hover:text-amber-300">
            {group.name}
          </h3>
        </PeekLink>

        {group.description ? (
          <p className="line-clamp-2 text-[12.5px] leading-snug text-stone-400">
            {group.description}
          </p>
        ) : null}

        <div className="mt-auto flex items-center gap-3 pt-2 text-[12px] text-stone-400">
          <span className="inline-flex items-center gap-1">
            <Users className="h-3 w-3" aria-label="Members" />
            {group.memberCount}
          </span>
          <span className="inline-flex items-center gap-1">
            <BookOpen className="h-3 w-3" aria-label="Titles" />
            {group.itemCount}
          </span>
          {group.ownerNickname ? (
            <Link
              href={`/profile/${group.ownerNickname}`}
              className="ml-auto truncate text-[12px] text-stone-400 transition-colors hover:text-stone-200"
            >
              {group.ownerNickname}
            </Link>
          ) : null}
        </div>

        <div className="pt-1">
          {group.isMember ? (
            <Link href={`/groups/${group.id}`} className="block">
              <Button variant="secondary" size="sm" className="w-full">
                Open group
              </Button>
            </Link>
          ) : isAuthenticated ? (
            group.requestStatus === 'pending' ? (
              <span className="flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-stone-800/60 text-[12.5px] text-stone-400">
                <Clock className="h-3.5 w-3.5" />
                Request sent
              </span>
            ) : (
              <form action={requestGroupAccess.bind(null, group.id)}>
                <RequestAccessSubmitButton
                  variant="secondary"
                  className="w-full"
                  label={group.requestStatus === 'declined' ? 'Ask again' : 'Ask to join'}
                />
              </form>
            )
          ) : (
            <Link href={`/groups/${group.id}`} className="block">
              <Button variant="secondary" size="sm" className="w-full">
                Look inside
              </Button>
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
