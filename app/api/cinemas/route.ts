// GET /api/cinemas?lat=..&lon=..  — cinemas within ~15 km, nearest first.
// Coordinates come from the browser, are used for this one lookup and are
// never stored or logged. Requires a session.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { cinemasNear } from '@/lib/cinemas';
import { rateGuard } from '@/lib/rateGuard';

const overBudget = rateGuard(30, 60_000);

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ cinemas: [] }, { status: 401 });
  if (overBudget(user.id)) return NextResponse.json({ cinemas: [] }, { status: 429 });

  const { searchParams } = new URL(request.url);
  const lat = Number(searchParams.get('lat'));
  const lon = Number(searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ cinemas: [] }, { status: 400 });
  }

  const cinemas = await cinemasNear(lat, lon);
  return NextResponse.json(
    { cinemas },
    { headers: { 'Cache-Control': 'private, max-age=3600' } }
  );
}
