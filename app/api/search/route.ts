// GET /api/search?source=<source>&q=<words>&page=<n>
// One outside source per request, so a slow one never holds up the others and a
// failed one says so (502) instead of passing for "nothing found".

import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { rateGuard } from '@/lib/rateGuard';
import { searchSource } from '@/lib/providers/search';
import { MAX_PAGE, MIN_QUERY, SOURCES, tidy, type SearchSource } from '@/lib/search';

/** A search is three of these. The page stops a person much earlier (PER_HOUR in lib/search.ts): this stops a script. */
const overBudget = rateGuard(60, 60_000);
const overHour = rateGuard(200, 3_600_000);

export async function GET(request: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json(null, { status: 401 });

  const params = new URL(request.url).searchParams;
  const source = params.get('source') as SearchSource;
  // Tidied here too: "Dune" and " dune " must be one entry in the shared cache.
  const query = tidy(params.get('q') ?? '').slice(0, 100);
  const page = Number(params.get('page') ?? 1);
  if (!SOURCES.includes(source) || query.length < MIN_QUERY || !Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    return NextResponse.json(null, { status: 400 });
  }
  if (overBudget(user.id) || overHour(user.id)) return NextResponse.json(null, { status: 429 });

  const found = await searchSource(source, query, page);
  if (!found) return NextResponse.json(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  // A day in this browser: asking again does not even reach the server.
  return NextResponse.json(found, { headers: { 'Cache-Control': 'private, max-age=86400' } });
}
