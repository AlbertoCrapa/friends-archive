'use server';

// ============================================
// Notification server actions
// ============================================
//
// Rows are written only by triggers (no INSERT policy); the recipient may mark
// their own read, which the UPDATE policy limits to user_id = auth.uid().

import { revalidatePath } from 'next/cache';
import { createClient, getUser } from '@/lib/supabase/server';

/** Mark every unread notification of the current user as read. */
export async function markNotificationsRead(): Promise<{ error: string | null }> {
  const user = await getUser();
  if (!user) return { error: 'Not signed in.' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .is('read_at', null);
  // The header is in the dashboard layout, so every page under it re-reads it.
  revalidatePath('/', 'layout');
  return { error: error ? 'Could not mark notifications read.' : null };
}
