// Reads behind /admin. The page has already passed requireAdmin().
import { serviceFetch } from '@/lib/supabase/service';
import type { MediaType } from '@/types';

export interface AdminOverview {
  totals: Record<
    'members' | 'members_new_30d' | 'active_7d' | 'active_30d' | 'groups_public' | 'groups_private' | 'titles' | 'finished' | 'comments' | 'no_artwork' | 'not_linked' | 'requests_waiting',
    number
  >;
  types: Partial<Record<MediaType, number>>;
  days: { day: string; titles: number; comments: number; members: number }[];
  /** id and name are null for a private group: counted, not named. */
  groups: { id: string | null; name: string | null; owner: string; created_at: string; members: number; titles: number; last_added: string | null }[];
  members: { nickname: string; joined: string; last_seen: string | null; plan: string | null; groups: number; added: number; finished: number }[];
}

export const getAdminOverview = () => serviceFetch<AdminOverview>('rpc/admin_overview', { method: 'POST', body: {} });
export const getMigrationStatus = () => serviceFetch<{ migration: string; done: boolean }[]>('rpc/migration_status', { method: 'POST', body: {} });
export const getAllowedEmails = () => serviceFetch<{ email: string; note: string | null; created_at: string }[]>('allowed_emails?select=email,note,created_at&order=created_at.desc&limit=1000');
