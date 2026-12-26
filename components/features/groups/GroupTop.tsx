import Link from 'next/link';
import { ArrowLeft, Globe, Lock, Users } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

// The top of a group's page, shared with its loading screen so that nothing
// moves when the real one arrives.

export const BackFromGroup = ({ isMember }: { isMember: boolean }) => (
  <Link
    href={isMember ? '/dashboard' : '/dashboard#public-groups'}
    className="inline-flex items-center gap-1.5 text-[12.5px] text-stone-500 transition-colors hover:text-stone-200"
  >
    <ArrowLeft className="h-3.5 w-3.5" />
    {isMember ? 'My archives' : 'Public groups'}
  </Link>
);

export const GroupBadge = ({ visibility }: { visibility: string }) => (
  <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-stone-800 px-1.5 py-0.5 text-[11.5px] font-medium text-stone-400">
    {visibility === 'public' ? (
      <>
        <Globe className="h-2.5 w-2.5" /> Public
      </>
    ) : (
      <>
        <Lock className="h-2.5 w-2.5" /> Private
      </>
    )}
  </span>
);

/**
 * Who is in this group. Names, not a number: an archive is the people keeping
 * it, and a count of five tells you nothing about whether you know them.
 *
 * Written as a sentence, not as chips. Chips made the members look exactly like
 * the Private badge sitting two lines above them — same pill, same size, same
 * grey — so a phone showed one undifferentiated field of little boxes. A badge
 * marks a STATE; a list of people is just text, and reads as text.
 */
export function MemberRoster({ members }: { members: string[] }) {
  const count = members.length;
  const shown = members.slice(0, 5);
  const extra = count - shown.length;

  return (
    <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-stone-500">
      <Users className="h-3.5 w-3.5 shrink-0 text-stone-600" aria-hidden />
      <span className="shrink-0 font-medium text-stone-400">
        {count} {count === 1 ? 'member' : 'members'}
      </span>
      {shown.length > 0 ? (
        <>
          <span aria-hidden className="shrink-0 text-stone-700">
            ·
          </span>
          <span className="truncate">
            {shown.join(', ')}
            {extra > 0 ? ` and ${extra} more` : ''}
          </span>
        </>
      ) : null}
    </p>
  );
}

export const GroupDescription = ({ text }: { text: string }) => (
  <p className="max-w-2xl text-[13.5px] leading-relaxed text-stone-500">{text}</p>
);

/** The archive's shape, measured on the real one: the tonight button, filters, rows. */
export const ArchiveSkeleton = () => (
  <div role="status" aria-label="Loading catalogue">
    <Skeleton className="h-11 w-full sm:w-80" />
    <Skeleton className="mt-6 h-9 w-full" />
    <Skeleton className="mt-2 h-9 w-full sm:w-96" />
    <Skeleton className="mt-2 h-9 w-full sm:hidden" />
    <div className="mt-[53px] space-y-1.5 sm:mt-7">
      {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-[114px] w-full sm:h-[94px]" />)}
    </div>
  </div>
);
