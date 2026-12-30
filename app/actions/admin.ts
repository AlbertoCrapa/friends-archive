'use server';

// Operator actions. A server action is a public endpoint whatever page it is
// drawn on, so every one of these checks requireAdmin() itself.

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { serviceFetch } from '@/lib/supabase/service';
import { buildTmdbUrl } from '@/lib/providers/tmdb';

export interface ActionResult {
  error: string | null;
  message?: string;
}
const DENIED: ActionResult = { error: 'Not allowed.' };

export async function allowEmail(_: ActionResult, form: FormData): Promise<ActionResult> {
  if (!(await requireAdmin())) return DENIED;
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  const note = String(form.get('note') ?? '').trim().slice(0, 100) || null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'That is not an email address.' };
  const { error } = await serviceFetch('allowed_emails?on_conflict=email', { method: 'POST', body: { email, note }, prefer: 'resolution=merge-duplicates,return=minimal' });
  revalidatePath('/admin');
  return error ? { error } : { error: null, message: `${email} can now register.` };
}

export async function disallowEmail(email: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return DENIED;
  const { error } = await serviceFetch(`allowed_emails?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE', prefer: 'return=minimal' });
  revalidatePath('/admin');
  return { error };
}

/** One `generic` notification per member: it lands in everyone's bell. */
export async function announce(_: ActionResult, form: FormData): Promise<ActionResult> {
  if (!(await requireAdmin())) return DENIED;
  const title = String(form.get('title') ?? '').trim().slice(0, 80);
  const body = String(form.get('body') ?? '').trim().slice(0, 240);
  const href = String(form.get('href') ?? '').trim();
  if (!title) return { error: 'Write a title.' };
  // Inside the app only: an announcement must not be able to send people elsewhere.
  if (href && !/^\/(?![/\\])[\w\-/?=#&.]*$/.test(href)) return { error: 'The link must be a page of this app, like /news.' };

  const { data: members, error: readError } = await serviceFetch<{ id: string }[]>('profiles?select=id&order=id&limit=1000');
  if (!members) return { error: readError };
  // ponytail: PostgREST hands back 1,000 members at most; page through them past that.
  const payload = { title, ...(body ? { body } : {}), ...(href ? { href } : {}) };
  const { error } = await serviceFetch('notifications', { method: 'POST', body: members.map((m) => ({ user_id: m.id, type: 'generic', payload })), prefer: 'return=minimal' });
  if (error) return { error: error.includes('notification_type_valid') ? 'Run docs/migrations/2026-12-10_activity_notifications.sql first.' : error };
  return { error: null, message: `Sent to ${members.length} ${members.length === 1 ? 'member' : 'members'}.` };
}

export interface HealthCheck {
  name: string;
  ok: boolean;
  ms: number;
  /** What to do about it, or what it answered. */
  detail: string;
}

/** Calls every outside service once, for real. The answer body is never returned: it could carry a key. */
export async function checkServices(): Promise<HealthCheck[]> {
  if (!(await requireAdmin())) return [];
  const env = process.env;
  const tmdb = buildTmdbUrl('configuration');
  const services: { name: string; key?: string; keyName?: string; url: string; headers?: Record<string, string>; hint?: string }[] = [
    { name: 'TMDB', key: env.TMDB_API_KEY, keyName: 'TMDB_API_KEY', url: tmdb.url, headers: tmdb.headers },
    { name: 'RAWG', key: env.RAWG_API_KEY, keyName: 'RAWG_API_KEY', url: `https://api.rawg.io/api/platforms?key=${env.RAWG_API_KEY}&page_size=1` },
    { name: 'OMDb', key: env.OMDB_API_KEY, keyName: 'OMDB_API_KEY', url: `https://www.omdbapi.com/?apikey=${env.OMDB_API_KEY}&i=tt0111161`, hint: 'Open the activation link in their email, or request a new key.' },
    { name: 'Gemini', key: env.GEMINI_API_KEY, keyName: 'GEMINI_API_KEY', url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', headers: { 'x-goog-api-key': env.GEMINI_API_KEY ?? '' } },
    { name: 'Mapbox', key: env.MAPBOX_TOKEN || env.NEXT_PUBLIC_MAPBOX_TOKEN, keyName: 'NEXT_PUBLIC_MAPBOX_TOKEN', url: `https://api.mapbox.com/styles/v1/mapbox/dark-v11?access_token=${env.MAPBOX_TOKEN || env.NEXT_PUBLIC_MAPBOX_TOKEN}`, hint: 'If the public token is limited to your site, set MAPBOX_TOKEN for the server.' },
    { name: 'Open Library', url: 'https://openlibrary.org/search.json?q=dune&limit=1&fields=key' },
    { name: 'The Guardian (news)', url: 'https://www.theguardian.com/film/rss' },
    { name: 'Variety (news)', url: 'https://variety.com/v/film/feed/' },
    { name: 'Deadline (news)', url: 'https://deadline.com/v/film/feed/' },
    { name: 'Eurogamer (news)', url: 'https://www.eurogamer.net/feed/news' },
    { name: 'Polygon (news)', url: 'https://www.polygon.com/rss/index.xml' },
    { name: 'Literary Hub (news)', url: 'https://lithub.com/feed/' },
  ];
  return Promise.all(
    services.map(async ({ name, key, keyName, url, headers, hint }) => {
      if (keyName && !key) return { name, ok: false, ms: 0, detail: `${keyName} is not set.` };
      const start = Date.now();
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'TheFriendsArchive/1.0 (health check)', ...headers }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
        await res.body?.cancel();
        const refused = res.status === 401 || res.status === 403;
        const detail = res.ok ? 'Answering' : [refused && keyName ? `${keyName} was refused.` : `Answered ${res.status}.`, hint].filter(Boolean).join(' ');
        return { name, ok: res.ok, ms: Date.now() - start, detail };
      } catch {
        return { name, ok: false, ms: Date.now() - start, detail: 'No answer in 8 seconds.' };
      }
    })
  );
}
