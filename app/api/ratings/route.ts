// GET /api/ratings?id=tmdb:movie:123 — IMDb / Rotten Tomatoes / Metacritic, awards, reviews. Session required.
import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { criticsFor } from '@/lib/ratings';
import { rateGuard } from '@/lib/rateGuard';

const NONE = { ratings: [], reviews: [] };
const overBudget = rateGuard(40, 60_000, 400);

export async function GET(request: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json(NONE, { status: 401 });
  if (overBudget(user.id)) return NextResponse.json(NONE, { status: 429 });
  const id = new URL(request.url).searchParams.get('id') ?? '';
  return NextResponse.json(
    await criticsFor(id),
    { headers: { 'Cache-Control': 'private, max-age=86400' } }
  );
}
