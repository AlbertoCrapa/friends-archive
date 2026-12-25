import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/admin';
import { ADMIN_TABS, AdminPage, type AdminTab } from '@/components/features/admin/AdminPage';

export const metadata = { title: 'Admin' };

// Always fresh: a meter you have to guess the age of is not a meter.
export const dynamic = 'force-dynamic';

/**
 * /admin — the operator's page. A member who guesses the URL gets the 404 they
 * would have got if the route didn't exist. The gate is ADMIN_EMAILS
 * (lib/admin.ts).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (!(await requireAdmin())) notFound();
  const { tab } = await searchParams;
  return <AdminPage tab={tab && Object.hasOwn(ADMIN_TABS, tab) ? (tab as AdminTab) : 'overview'} />;
}
