import { redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { BottomNav } from '@/components/layout/BottomNav';
import { Header } from '@/components/layout/Header';
import { PageTransition } from '@/components/layout/PageTransition';
import { RouteFreshness } from '@/components/layout/RouteFreshness';
import { InstalledApp } from '@/components/features/groups/OfflineApp';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();

  if (!user) {
    redirect('/login');
  }
  const supabase = await createClient();
  const { data: profile } = await supabase.from('profiles').select('nickname').eq('id', user.id).maybeSingle();

  const renderedAt = Date.now();

  return (
    <div className="min-h-screen">
      <InstalledApp renderedAt={renderedAt} nickname={profile?.nickname ?? null} />
      <RouteFreshness renderedAt={renderedAt} />
      <Header />
      <PageTransition>
        {/* Bottom padding clears the phone tab bar. */}
        <main className="max-w-6xl mx-auto px-6 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-8">{children}</main>
      </PageTransition>
      <BottomNav nickname={profile?.nickname ?? null} />
    </div>
  );
}
