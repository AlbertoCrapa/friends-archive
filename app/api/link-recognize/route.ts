// ============================================================================
// GET /api/link-recognize?url=<social post link>
//
// A pasted post → every work it is about, each already matched to a provider:
//
//   1. read the post: all of it on Instagram (every slide, the video, the
//      sound), elsewhere the caption + image (oEmbed, else og: tags)
//   2. Gemini Flash-Lite lists each work with the words that name it
//   3. the normal provider search for each title, best hit picked. A film or
//      series whose words do not lead to it is an invention, and is dropped
//
// Returns { items: [{ recognized, work }] }. `work` null means the model named
// something the provider didn't find — the client still offers it, unlinked,
// by name. The member confirms or drops each one. Requires a session.
// ============================================================================

import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { searchExternal } from '@/lib/providers';
import { fetchImageBase64, fetchLinkPreview, fetchSlides, type LinkPreview, type PostPart } from '@/lib/providers/socialPreview';
import { isInstagram, readInstagram } from '@/lib/providers/instagram';
import { recognizeWorks, type RecognizedWork } from '@/lib/providers/gemini';
import { norm, pickBest, sameName, startsSame } from '@/lib/providers/pickBest';
import { rateGuard } from '@/lib/rateGuard';
import type { ExternalWork, MediaType } from '@/types';

/** Downloading and watching a reel takes 10 to 30 seconds. */
export const maxDuration = 60;

/** Gemini's free tier is a small daily count shared by the whole app. */
const overBudget = rateGuard(8, 60_000, 60);

async function filesOf(preview: LinkPreview): Promise<PostPart[]> {
  const parts = preview.slides?.length ? await fetchSlides(preview.slides) : [];
  if (parts.length > 0 || !preview.imageUrl) return parts;
  const image = await fetchImageBase64(preview.imageUrl);
  return image ? [image] : [];
}

/**
 * The provider's entry with this title, or null. Never simply its first hit: a
 * list of new books brought back whatever shared a word with them. A film may
 * also match by year, because TMDB ranks well and some have two English titles.
 */
async function find(type: MediaType, { title, year }: RecognizedWork): Promise<ExternalWork | null> {
  const close = (w: ExternalWork) => isFilm(type) && !!year && !!w.year && Math.abs(w.year - year) <= 1;
  return pickBest((await searchExternal(type, title)).filter((w) => startsSame(w.title, title) || close(w)), title, year);
}

const isFilm = (type: MediaType) => type === 'movie' || type === 'tv_series';

/** The provider's entry for one recognised work; null = by name only, undefined = drop it. */
async function match(r: RecognizedWork): Promise<ExternalWork | null | undefined> {
  if (!isFilm(r.type)) return find(r.type, r);
  // Films and series are easily taken for one another, so the other shelf is the second try.
  const kinds = [r.type, r.type === 'movie' ? 'tv_series' : 'movie'] as const;
  if (r.name === undefined || sameName(r.name, r.title)) {
    return (await find(kinds[0], r)) ?? (await find(kinds[1], r));
  }
  // The post uses another name: a translated title, or words that name nothing.
  // TMDB searches titles in every language, so a real one leads to the same film.
  // ponytail: films and series only; Open Library and RAWG do not search that
  // way, so a book or game is trusted and left to the member's ×.
  for (const kind of kinds) {
    const work = (await searchExternal(kind, r.name)).find((w) => norm(w.title) === norm(r.title));
    if (work) return work;
  }
  return undefined;
}

export async function GET(request: Request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url).searchParams.get('url')?.trim() ?? '';
  if (!url || url.length > 2048) {
    return NextResponse.json({ error: 'bad_url' }, { status: 400 });
  }
  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }
  if (overBudget(user.id)) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  const preview = (isInstagram(url) ? await readInstagram(url) : null) ?? (await fetchLinkPreview(url));
  if (!preview) {
    return NextResponse.json({ error: 'unreadable' }, { status: 422 });
  }

  const recognized = await recognizeWorks(preview, await filesOf(preview));
  if (!recognized) {
    return NextResponse.json({ error: 'busy' }, { status: 503 });
  }
  if (recognized.length === 0) {
    return NextResponse.json({ error: 'not_recognized' }, { status: 422 });
  }

  // One search per work, in parallel. A list of games is a burst on RAWG's
  // monthly quota — recognizeWorks caps the list for exactly this reason.
  const matched = await Promise.all(
    recognized.map(async (r) => ({
      recognized: { type: r.type, title: r.title, year: r.year },
      work: await match(r),
    }))
  );

  // Two names for the same work ("Wallace & Gromit" / "The Curse of the
  // Were-Rabbit") can land on one provider id — keep the first.
  const seen = new Set<string>();
  const items = matched.filter(({ work }) => {
    if (work === undefined) return false;
    if (!work) return true;
    if (seen.has(work.external_id)) return false;
    seen.add(work.external_id);
    return true;
  });
  if (items.length === 0) {
    return NextResponse.json({ error: 'not_recognized' }, { status: 422 });
  }

  return NextResponse.json({ items });
}
