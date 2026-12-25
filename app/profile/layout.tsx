import { Header } from '@/components/layout/Header';
import { BottomNav } from '@/components/layout/BottomNav';
import { createClient, getUser } from '@/lib/supabase/server';

export default async function ProfileLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Profiles are public: the tab bar is only for a signed-in visitor.
  const user = await getUser();
  const nickname = user
    ? (await (await createClient()).from('profiles').select('nickname').eq('id', user.id).maybeSingle()).data?.nickname ?? null
    : null;

  return (
    <div className="min-h-screen">
      <Header />
      <main className={`max-w-6xl mx-auto px-6 py-8 ${user ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-8' : ''}`}>{children}</main>
      {user && <BottomNav nickname={nickname} />}
    </div>
  );
}
