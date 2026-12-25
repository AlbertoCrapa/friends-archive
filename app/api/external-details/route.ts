// ============================================================================
// GET /api/external-details?id=<external_id>
// Returns full normalized metadata for a single work, so selecting a suggestion
// can auto-fill fields the search list omits (director/runtime, developer, etc)
// plus the artwork link (already known from search — repeated here so an item
// linked before we stored artwork can refresh it with one call).
// Server-side (keeps keys off the client). Requires a session.
// ============================================================================

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getExternalDetails } from '@/lib/providers';
import { rateGuard } from '@/lib/rateGuard';

const overBudget = rateGuard(120, 60_000);

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ metadata: null }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id') ?? '';
  // Namespaced provider ids only: the id is interpolated into the provider's URL.
  if (!/^[a-z]+:[a-z]+:[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ metadata: null }, { status: 400 });
  }

  if (overBudget(user.id)) {
    return NextResponse.json({ metadata: null }, { status: 429 });
  }

  const details = await getExternalDetails(id);
  return NextResponse.json({
    metadata: details?.metadata ?? null,
    genre: details?.genre ?? null,
    image_url: details?.image_url ?? null,
    external_id: details?.external_id ?? null,
    external_url: details?.external_url ?? null,
  });
}
