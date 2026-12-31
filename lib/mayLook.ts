import { cache } from 'react';
import { getUser } from '@/lib/supabase/server';
import { rateGuard } from '@/lib/rateGuard';

const overBudget = rateGuard(60, 60_000, 1000);

/**
 * For pages whose address holds an outside id (/people/6193): every new id is a
 * new call to a provider, so only a member, and only at a human pace. Counted
 * once per page, however many parts of it ask.
 */
export const mayLook = cache(async (): Promise<boolean> => {
  const user = await getUser();
  return !!user && !overBudget(user.id);
});
