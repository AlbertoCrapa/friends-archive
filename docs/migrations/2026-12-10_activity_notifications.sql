-- ============================================================================
-- THE FRIEND ARCHIVE — Activity notifications                     (2026-12-10)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Additive and idempotent.
--
-- WHAT: widens public.notifications (item-delete migration, 2026-07-23) from
-- one kind to the group's activity, so the bell finally has something to read:
--   item_deleted   — a member deleted a title           (existing trigger)
--   item_added     — a member added a title             (new trigger)
--   comment_added  — a member commented on a title      (new trigger)
--   generic        — free text: payload { title, body, href? }, for
--                    announcements written by hand or by a future function
--
-- FLOOD GUARD: an archive import adds dozens of titles in one go. Instead of a
-- row per title, an UNREAD item_added from the same actor in the same group in
-- the last hour is bumped: payload.count + 1, newest title, fresh created_at.
--
-- Depends on: 2026-07-23_item_delete_notifications.sql, 2026-06-27_comments.sql.
-- ============================================================================


-- 1. Allow the new kinds ------------------------------------------------------
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notification_type_valid;
ALTER TABLE public.notifications ADD CONSTRAINT notification_type_valid
  CHECK (type IN ('item_deleted', 'item_added', 'comment_added', 'generic'));


-- 2. A member added a title ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_item_added()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_name TEXT;
  v_member     UUID;
BEGIN
  SELECT name INTO v_group_name FROM public.groups WHERE id = NEW.group_id;

  FOR v_member IN
    SELECT gm.user_id FROM public.group_members gm
    WHERE gm.group_id = NEW.group_id AND gm.user_id IS DISTINCT FROM NEW.added_by
  LOOP
    UPDATE public.notifications n
       SET payload = n.payload
                     || jsonb_build_object(
                          'count', COALESCE((n.payload->>'count')::int, 1) + 1,
                          'item_id', NEW.id,
                          'item_title', NEW.title,
                          'item_type', NEW.type),
           created_at = NOW()
     WHERE n.user_id = v_member
       AND n.group_id = NEW.group_id
       AND n.actor_id = NEW.added_by
       AND n.type = 'item_added'
       AND n.read_at IS NULL
       AND n.created_at > NOW() - INTERVAL '1 hour';

    IF NOT FOUND THEN
      INSERT INTO public.notifications (user_id, group_id, actor_id, type, payload)
      VALUES (v_member, NEW.group_id, NEW.added_by, 'item_added',
              jsonb_build_object(
                'count', 1,
                'item_id', NEW.id,
                'item_title', NEW.title,
                'item_type', NEW.type,
                'group_name', v_group_name));
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_item_added ON public.media_items;
CREATE TRIGGER trg_notify_item_added
  AFTER INSERT ON public.media_items
  FOR EACH ROW EXECUTE FUNCTION public.notify_item_added();

REVOKE EXECUTE ON FUNCTION public.notify_item_added() FROM anon, authenticated;


-- 3. A member commented -------------------------------------------------------
-- Everyone else in the group hears about it: a thread on a shared shelf is a
-- conversation the whole group is in.
CREATE OR REPLACE FUNCTION public.notify_comment_added()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item  public.media_items%ROWTYPE;
  v_group_name TEXT;
BEGIN
  SELECT * INTO v_item FROM public.media_items WHERE id = NEW.media_item_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT name INTO v_group_name FROM public.groups WHERE id = v_item.group_id;

  INSERT INTO public.notifications (user_id, group_id, actor_id, type, payload)
  SELECT gm.user_id, v_item.group_id, NEW.author_id, 'comment_added',
         jsonb_build_object(
           'item_id', v_item.id,
           'item_title', v_item.title,
           'item_type', v_item.type,
           'group_name', v_group_name,
           'excerpt', left(NEW.body, 140))
  FROM public.group_members gm
  WHERE gm.group_id = v_item.group_id
    AND gm.user_id IS DISTINCT FROM NEW.author_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_comment_added ON public.comments;
CREATE TRIGGER trg_notify_comment_added
  AFTER INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_comment_added();

REVOKE EXECUTE ON FUNCTION public.notify_comment_added() FROM anon, authenticated;


-- 4. Generic notifications ----------------------------------------------------
-- No INSERT policy exists, so a generic row is written from the SQL Editor (or
-- the service role). One per recipient, e.g. an announcement to everyone:
--
-- INSERT INTO public.notifications (user_id, type, payload)
-- SELECT id, 'generic', jsonb_build_object(
--   'title', 'New: covers view',
--   'body',  'Switch any archive to Covers to see the posters.',
--   'href',  '/dashboard')
-- FROM public.profiles;


-- 5. Verify -------------------------------------------------------------------
-- SELECT tgname FROM pg_trigger
--   WHERE tgrelid IN ('public.media_items'::regclass, 'public.comments'::regclass)
--     AND NOT tgisinternal;
