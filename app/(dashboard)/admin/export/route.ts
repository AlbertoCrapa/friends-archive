import { requireAdmin } from '@/lib/admin';
import { exportCalls } from '@/lib/usage/query';
import { parseFilters } from '@/lib/usage/stats';

const COLUMNS = ['created_at', 'provider', 'endpoint', 'status', 'ok', 'cached', 'duration_ms'] as const;

/** The filtered calls as CSV. Same gate as the page, same 404. */
export async function GET(request: Request) {
  if (!(await requireAdmin())) return new Response('Not found', { status: 404 });
  const calls = await exportCalls(parseFilters(Object.fromEntries(new URL(request.url).searchParams)));
  if (!calls) return new Response('The calls could not be read. Try again.', { status: 502 });
  const lines = calls.map((call) => COLUMNS.map((c) => `"${String(call[c] ?? '').replace(/"/g, '""')}"`).join(','));
  return new Response([COLUMNS.join(','), ...lines].join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="api-usage-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
