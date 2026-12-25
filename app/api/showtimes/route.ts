// GET /api/showtimes?webtic=5037,5064&title=Dune: Part Three
// Where and when one film is on, across the cinemas the phone already knows
// are nearby (their WebTic ids come from the device cache). Session required.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { filmAt } from '@/lib/cinemas';
import { rateGuard } from '@/lib/rateGuard';

const overBudget = rateGuard(30, 60_000);

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ cinemas: [] }, { status: 401 });
  if (overBudget(user.id)) return NextResponse.json({ cinemas: [] }, { status: 429 });

  const params = new URL(request.url).searchParams;
  const title = (params.get('title') ?? '').slice(0, 200);
  const ids = (params.get('webtic') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 8);
  if (!title || ids.length === 0) return NextResponse.json({ cinemas: [] }, { status: 400 });

  const found = await Promise.all(ids.map(async (webticId) => ({ webticId, film: await filmAt(webticId, title) })));
  return NextResponse.json({ cinemas: found.filter((c) => c.film) }, { headers: { 'Cache-Control': 'private, max-age=1800' } });
}
