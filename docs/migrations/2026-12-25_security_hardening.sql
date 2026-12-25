-- ============================================================================
-- THE FRIEND ARCHIVE — Security hardening                          (2026-12-25)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Idempotent. Touches no data.
-- Works whether or not the 2026-12-10 migrations have been run.
--
-- 1. FUNCTIONS. Postgres lets PUBLIC execute every new function. The earlier
--    migrations revoked from `anon` and `authenticated` by name, which leaves
--    the PUBLIC grant standing, so both roles kept the right through it.
--    Confirmed on the live database 2026-12-25: a caller holding only the
--    public anon key reached the DELETE inside prune_api_usage().
-- 2. YOUR OWN ROWS. The UPDATE policies on item_statuses and
--    consumption_records checked only that the row is yours, so it could be
--    re-pointed at a title in a group you do not belong to, and a note would
--    show up there. Now the title must be in one of your groups, as on INSERT.
-- ============================================================================

-- 1a. Operator only / trigger only -------------------------------------------
-- A trigger fires without its caller holding EXECUTE, so nothing stops working.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('prune_api_usage', 'supabase_footprint', 'get_max_groups_owned', 'get_max_groups_total',
                        'handle_new_user', 'handle_new_group', 'handle_updated_at',
                        'notify_item_deleted', 'notify_item_added', 'notify_comment_added')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;

  -- 1b. Signed-in members only: RLS policies and the join-request flow.
  FOR f IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('is_group_member', 'is_group_owner', 'is_group_public', 'can_create_group', 'can_join_group',
                        'request_group_access', 'cancel_join_request', 'approve_join_request', 'decline_join_request')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- 1c. Functions created from now on start closed to visitors.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;

-- 2. Own rows stay inside your groups ----------------------------------------
DROP POLICY IF EXISTS "Users can update their own item status" ON public.item_statuses;
CREATE POLICY "Users can update their own item status"
  ON public.item_statuses FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.media_items mi
                WHERE mi.id = media_item_id AND public.is_group_member(mi.group_id, (SELECT auth.uid())))
  );

DROP POLICY IF EXISTS "Users can update their own consumption records" ON public.consumption_records;
CREATE POLICY "Users can update their own consumption records"
  ON public.consumption_records FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.media_items mi
                WHERE mi.id = media_item_id AND public.is_group_member(mi.group_id, (SELECT auth.uid())))
  );
