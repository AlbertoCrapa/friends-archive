import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getUser, myNickname } from '@/lib/supabase/server';
import { BottomNav } from '@/components/layout/BottomNav';
import { Header } from '@/components/layout/Header';
import { PageTransition } from '@/components/layout/PageTransition';
import { RouteFreshness } from '@/components/layout/RouteFreshness';
import { NudgeFeed } from '@/components/features/nudges/NudgeFeed';
import { SearchKey } from '@/components/features/search/SearchDoor';
import { InstalledApp } from '@/components/features/groups/OfflineApp';

// On their own, so that the header's reads start beside this one, not after it.
const Installed = async ({ renderedAt }: { renderedAt: number }) => <InstalledApp renderedAt={renderedAt} nickname={await myNickname()} />;
const Tabs = async () => <BottomNav nickname={await myNickname()} />;

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();

  if (!user) {
    redirect('/login');
  }
  const renderedAt = Date.now();

  return (
    <div className="min-h-screen">
      <Installed renderedAt={renderedAt} />
      <RouteFreshness renderedAt={renderedAt} />
      <Header />
      <SearchKey />
      <PageTransition>
        {/* Bottom padding clears the phone tab bar. */}
        <main className="max-w-6xl mx-auto px-6 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-8">{children}</main>
      </PageTransition>
      <Suspense fallback={null}>
        <NudgeFeed />
      </Suspense>
      <Tabs />
    </div>
  );
}
