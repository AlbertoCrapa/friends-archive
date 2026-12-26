'use client';

import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { InsightsSkeleton } from '@/components/features/profile/InsightsSkeleton';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

/** The name is in the address: no need to wait for it. Laid out like ProfileContent. */
export default function LoadingProfile() {
  const { nickname } = useParams<{ nickname: string }>();
  return (
    <div aria-busy className="max-w-2xl space-y-12">
      <div>
        <Link href="/dashboard">
          <Button variant="ghost" size="sm" className="gap-2 -ml-2">
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Button>
        </Link>
      </div>
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <h1 className="font-serif text-4xl sm:text-5xl text-stone-100 font-light">{decodeURIComponent(nickname)}</h1>
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-[86px] w-full" />
      </div>
      <InsightsSkeleton />
    </div>
  );
}
