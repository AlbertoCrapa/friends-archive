import { getUser, myNickname } from '@/lib/supabase/server';
import { LandingPageContent } from '@/components/features/landing/LandingPageContent';

export default async function LandingPage() {
  return <LandingPageContent isSignedIn={!!(await getUser())} nickname={await myNickname()} />;
}
