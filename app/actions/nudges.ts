'use server';

import { createClient, getUser } from '@/lib/supabase/server';
import type { NudgeKind, NudgeTone, NudgeWork } from '@/lib/nudges';

// Every rule is in the database functions (2026-12-31_nudges*.sql): who may ask
// whom, how many, and what an answer may be. Here only the words for a refusal.
const WHY: Record<string, string> = {
  too_many: 'That is a lot of nudges for one day. Try again tomorrow.',
  too_late: 'This nudge is no longer open.',
  not_found: 'This nudge is no longer open.',
  not_allowed: 'You can only ask about titles of your own groups.',
};
const say = (message: string) => WHY[Object.keys(WHY).find((key) => message.includes(key)) ?? ''] ?? 'Could not save. Try again.';

export async function sendNudge(input: { about: NudgeWork; to: string[]; kind: NudgeKind; note: string; days: string[]; offers: string[]; tone: NudgeTone | null }): Promise<{ sent: number; error: string | null }> {
  if (!(await getUser())) return { sent: 0, error: 'Not signed in.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(input.about.id ? 'send_nudge' : 'send_nudge_work', { ...(input.about.id ? { p_item: input.about.id } : { p_work: input.about }), p_to: input.to, p_kind: input.kind, p_note: input.note, p_days: input.days, p_offers: input.offers, p_tone: input.tone });
  return error ? { sent: 0, error: say(error.message) } : { sent: Number(data) || 0, error: null };
}

export async function answerNudge(id: string, answer: 'accept' | 'decline' | 'done', day?: string, trade?: string): Promise<{ error: string | null }> {
  if (!(await getUser())) return { error: 'Not signed in.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('answer_nudge', { p_id: id, p_answer: answer, p_day: day ?? null, p_trade: trade ?? null });
  return { error: error ? say(error.message) : null };
}
