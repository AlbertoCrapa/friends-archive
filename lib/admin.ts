// ============================================
// Who counts as the operator.
//
// This app has group owners, but no global admin — and it shouldn't grow one
// in the database for a single ops page. Membership here is an env var: the
// operator is whoever the deployment says it is, which is exactly the set of
// people who can already read the service role key.
// ============================================

import { createClient, getUser } from '@/lib/supabase/server';

/** Lower-cased ADMIN_EMAILS, comma-separated. Empty means nobody. */
function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The signed-in user's email if they are an operator, otherwise null.
 *
 * Fails closed in every direction: no session, no ADMIN_EMAILS set, email not
 * on the list — all null. Callers should notFound() rather than redirect, so
 * an ordinary member who guesses the URL learns only that there is no page
 * there.
 */
export async function requireAdmin(): Promise<string | null> {
  const allowed = adminEmails();
  if (allowed.length === 0) return null;

  const claimed = (await getUser())?.email?.toLowerCase();
  if (!claimed || !allowed.includes(claimed)) return null;

  // What follows reads with the service role: ask Auth that this session is
  // still alive and the address still theirs, not just that the token is signed.
  const { data: { user } } = await (await createClient()).auth.getUser();
  const email = user?.email?.toLowerCase();
  return email && allowed.includes(email) ? email : null;
}

/** True when nobody is configured — the admin page uses this to say so. */
export function adminListIsEmpty(): boolean {
  return adminEmails().length === 0;
}
