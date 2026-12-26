-- ============================================================================
-- THE FRIEND ARCHIVE — Admin overview                              (2026-12-25)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Idempotent, touches no data.
-- Adds two READ-ONLY functions for /admin, callable by the service role alone:
--
--   migration_status()  which migrations this database has had. Also handy here:
--                         SELECT * FROM public.migration_status();
--   admin_overview()    totals, 30 days of activity, groups, members.
--
-- PRIVACY: counts and nicknames only. No email, note or comment leaves the
-- database, and a private group is counted without giving its name.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.migration_status()
RETURNS TABLE (migration text, done boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
WITH fn AS (SELECT p.oid, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
     trg AS (SELECT tgname FROM pg_trigger WHERE NOT tgisinternal),
     col AS (SELECT table_name || '.' || column_name AS c FROM information_schema.columns WHERE table_schema = 'public')
SELECT * FROM (VALUES
  ('2026-06-27_comments',               to_regclass('public.comments') IS NOT NULL),
  ('2026-06-27_tags',                   to_regclass('public.idx_media_items_genre_trgm') IS NOT NULL),
  ('2026-07-08_per_member_status',      to_regclass('public.item_statuses') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM col WHERE c = 'media_items.status')),
  ('2026-07-23_item_delete_notifications', EXISTS (SELECT 1 FROM trg WHERE tgname = 'trg_notify_item_deleted')),
  ('2026-07-23_rls_hardening',          EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'media_items' AND policyname = 'Group members can add items' AND with_check LIKE '%is_group_member%')),
  ('2026-07-23_signup_allowlist',       to_regclass('public.allowed_emails') IS NOT NULL),
  ('2026-07-27_not_interested_status',  EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = to_regtype('public.item_status') AND enumlabel = 'not_interested')),
  ('2026-09-19_item_artwork',           EXISTS (SELECT 1 FROM col WHERE c = 'media_items.image_url')),
  ('2026-09-20_item_ratings',           EXISTS (SELECT 1 FROM col WHERE c = 'consumption_records.rating')),
  ('2026-09-22_api_usage',              to_regclass('public.api_usage') IS NOT NULL),
  ('2026-09-22_supabase_footprint',     EXISTS (SELECT 1 FROM fn WHERE proname = 'supabase_footprint')),
  ('2026-12-10_activity_notifications', EXISTS (SELECT 1 FROM trg WHERE tgname = 'trg_notify_item_added') AND EXISTS (SELECT 1 FROM trg WHERE tgname = 'trg_notify_comment_added')),
  ('2026-12-10_favourite_people',       to_regclass('public.favourite_people') IS NOT NULL),
  ('2026-12-25_admin_overview',         EXISTS (SELECT 1 FROM fn WHERE proname = 'admin_overview')),
  ('2026-12-25_security_hardening',     NOT EXISTS (SELECT 1 FROM fn WHERE proname IN ('prune_api_usage', 'is_group_member') AND has_function_privilege('anon', oid, 'EXECUTE'))),
  ('2026-12-26_personal_rating',        EXISTS (SELECT 1 FROM col WHERE c = 'item_statuses.rating')),
  ('2026-12-26_favourite_cinemas',      to_regclass('public.favourite_cinemas') IS NOT NULL)
) AS t(migration, done)
ORDER BY migration;
$$;

CREATE OR REPLACE FUNCTION public.admin_overview()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
SELECT jsonb_build_object(
  'totals', jsonb_build_object(
    'members',        (SELECT count(*) FROM profiles),
    'members_new_30d',(SELECT count(*) FROM profiles WHERE created_at > now() - interval '30 days'),
    'active_7d',      (SELECT count(*) FROM auth.users WHERE last_sign_in_at > now() - interval '7 days'),
    'active_30d',     (SELECT count(*) FROM auth.users WHERE last_sign_in_at > now() - interval '30 days'),
    'groups_public',  (SELECT count(*) FROM groups WHERE visibility = 'public'),
    'groups_private', (SELECT count(*) FROM groups WHERE visibility = 'private'),
    'titles',         (SELECT count(*) FROM media_items),
    'finished',       (SELECT count(*) FROM consumption_records),
    'comments',       (SELECT count(*) FROM comments),
    'no_artwork',     (SELECT count(*) FROM media_items WHERE image_url IS NULL),
    'not_linked',     (SELECT count(*) FROM media_items WHERE external_id IS NULL),
    'requests_waiting', (SELECT count(*) FROM group_join_requests WHERE status = 'pending')),
  'types', (SELECT coalesce(jsonb_object_agg(type, n), '{}') FROM (SELECT type, count(*) n FROM media_items GROUP BY type) t),
  'days', (
    SELECT jsonb_agg(jsonb_build_object('day', d::date, 'titles', coalesce(i.n, 0), 'comments', coalesce(c.n, 0), 'members', coalesce(p.n, 0)) ORDER BY d)
    FROM generate_series((now() AT TIME ZONE 'UTC')::date - 29, (now() AT TIME ZONE 'UTC')::date, interval '1 day') d
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'UTC')::date k, count(*) n FROM media_items WHERE created_at > now() - interval '31 days' GROUP BY 1) i ON i.k = d::date
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'UTC')::date k, count(*) n FROM comments    WHERE created_at > now() - interval '31 days' GROUP BY 1) c ON c.k = d::date
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'UTC')::date k, count(*) n FROM profiles    WHERE created_at > now() - interval '31 days' GROUP BY 1) p ON p.k = d::date),
  'groups', (
    SELECT coalesce(jsonb_agg(g ORDER BY g.last_added DESC NULLS LAST), '[]') FROM (
      SELECT CASE WHEN visibility = 'public' THEN gr.id END AS id,
             CASE WHEN visibility = 'public' THEN gr.name END AS name,
             pr.nickname AS owner, gr.created_at,
             (SELECT count(*) FROM group_members m WHERE m.group_id = gr.id) AS members,
             (SELECT count(*) FROM media_items i WHERE i.group_id = gr.id) AS titles,
             (SELECT max(i.created_at) FROM media_items i WHERE i.group_id = gr.id) AS last_added
      FROM groups gr JOIN profiles pr ON pr.id = gr.owner_id
      ORDER BY last_added DESC NULLS LAST LIMIT 50) g),
  'members', (
    SELECT coalesce(jsonb_agg(m ORDER BY m.last_seen DESC NULLS LAST), '[]') FROM (
      SELECT p.nickname, p.created_at AS joined, u.last_sign_in_at AS last_seen, s.plan,
             (SELECT count(*) FROM group_members x WHERE x.user_id = p.id) AS groups,
             (SELECT count(*) FROM media_items x WHERE x.added_by = p.id) AS added,
             (SELECT count(*) FROM consumption_records x WHERE x.user_id = p.id) AS finished
      FROM profiles p JOIN auth.users u ON u.id = p.id LEFT JOIN subscriptions s ON s.user_id = p.id
      ORDER BY u.last_sign_in_at DESC NULLS LAST LIMIT 100) m)
);
$$;

REVOKE ALL ON FUNCTION public.migration_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_overview()   FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migration_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_overview()   TO service_role;

-- What is still missing, right now:
SELECT * FROM public.migration_status() WHERE NOT done;
