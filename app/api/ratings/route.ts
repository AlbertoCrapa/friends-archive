// GET /api/ratings?id=tmdb:movie:123 — IMDb / Rotten Tomatoes / Metacritic. Session required.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { ratingsFor } from '@/lib/ratings';
import { rateGuard } from '@/lib/rateGuard';

const overBudget = rateGuard(40, 60_000);

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ratings: [] }, { status: 401 });
  if (overBudget(user.id)) return NextResponse.json({ ratings: [] }, { status: 429 });
  const id = new URL(request.url).searchParams.get('id') ?? '';
  return NextResponse.json(
    { ratings: await ratingsFor(id) },
    { headers: { 'Cache-Control': 'private, max-age=86400' } }
  );
}
