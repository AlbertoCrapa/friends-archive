// POST /api/smart-import  { header: string | null, lines: string[] }
//
// One chunk of a member's file, read by Gemini into import rows. The client
// sends the file chunk by chunk (lib/smartImport.ts sizes them), so every call
// stays small and the free tier's per-minute cap is respected by pacing there
// and by the guard here. Nothing is written: the member reviews the rows first.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { readImportChunk } from '@/lib/providers/gemini';
import { rateGuard } from '@/lib/rateGuard';
import { LINES_PER_CHUNK, MAX_CHUNK_CHARS, MAX_LINE_CHARS, sanitizeAiRows } from '@/lib/smartImport';

/** Gemini free tier is ~15 requests a minute for the whole app; one member gets 10. */
const overBudget = rateGuard(10, 60_000);

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ rows: null }, { status: 401 });
  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ rows: null, error: 'ai-off' }, { status: 503 });
  if (overBudget(user.id)) return NextResponse.json({ rows: null, error: 'busy' }, { status: 429 });

  const body = (await request.json().catch(() => null)) as { header?: unknown; lines?: unknown } | null;
  const header = typeof body?.header === 'string' ? body.header.slice(0, MAX_LINE_CHARS) : null;
  const lines = Array.isArray(body?.lines)
    ? body.lines.filter((l): l is string => typeof l === 'string').map((l) => l.slice(0, MAX_LINE_CHARS))
    : [];
  if (lines.length === 0 || lines.length > LINES_PER_CHUNK || lines.join('\n').length > MAX_CHUNK_CHARS + LINES_PER_CHUNK) {
    return NextResponse.json({ rows: null }, { status: 400 });
  }

  const text = [header, ...lines].filter(Boolean).join('\n');
  const raw = await readImportChunk(text);
  if (raw === null) return NextResponse.json({ rows: null, error: 'ai-failed' }, { status: 502 });
  return NextResponse.json({ rows: sanitizeAiRows(raw, text) });
}
