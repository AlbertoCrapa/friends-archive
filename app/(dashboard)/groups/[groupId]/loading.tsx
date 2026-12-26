'use client';

import { usePathname } from 'next/navigation';
import { ArchiveSkeleton, BackFromGroup, GroupBadge, GroupDescription, MemberRoster } from '@/components/features/groups/GroupTop';
import { Skeleton } from '@/components/ui/skeleton';
import { peekAt } from '@/lib/peek';

/** The card you pressed already named the group and who is in it. */
export default function LoadingGroup() {
  const known = peekAt(usePathname());
  return (
    <div aria-busy className="space-y-8">
      <div className="space-y-3">
        <BackFromGroup isMember />
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 space-y-2">
            {known ? <h1 className="page-title">{known.title}</h1> : <Skeleton className="h-9 w-56" />}
            {known?.visibility ? <div className="flex"><GroupBadge visibility={known.visibility} /></div> : <Skeleton className="h-5 w-16" />}
            {known?.description ? <GroupDescription text={known.description} /> : null}
            {known?.members ? <MemberRoster members={known.members} /> : <Skeleton className="h-4 w-44" />}
          </div>
          <Skeleton className="h-8 w-44" />
        </div>
      </div>
      <ArchiveSkeleton />
    </div>
  );
}
