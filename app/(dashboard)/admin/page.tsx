import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/admin';
import { parseFilters } from '@/lib/usage/stats';
import { ADMIN_TABS, AdminPage, type AdminTab } from '@/components/features/admin/AdminPage';

export const metadata = { title: 'Admin' };

// Always fresh: a meter you have to guess the age of is not a meter.
export const dynamic = 'force-dynamic';

/**
 * /admin — the operator's page. A member who guesses the URL gets the 404 they
 * would have got if the route didn't exist. The gate is ADMIN_EMAILS
 * (lib/admin.ts).
 */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await requireAdmin())) notFound();
  const params = await searchParams;
  const { tab } = params;
  return <AdminPage tab={typeof tab === 'string' && Object.hasOwn(ADMIN_TABS, tab) ? (tab as AdminTab) : 'usage'} filters={parseFilters(params)} />;
}
