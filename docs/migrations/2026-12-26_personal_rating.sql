-- ============================================================
-- Migration — The rating belongs to the member     (2026-12-26)
-- ============================================================
-- A rating used to sit on consumption_records, the row that means "I finished
-- this". Going back from Completed to Planned deletes that row, and took the
-- rating with it. What you thought of a film does not change because you want
-- to see it again, so the rating moves to item_statuses: one row per
-- (item, member), kept through every change of status.
--
-- Run this whole file as ONE query in the Supabase SQL Editor. Safe to repeat,
-- and safe before or after the deploy: until it has run the app simply offers
-- no stars.
--
-- Depends on: 2026-07-08_per_member_status, 2026-09-20_item_ratings.

ALTER TABLE public.item_statuses
  ADD COLUMN IF NOT EXISTS rating SMALLINT;

ALTER TABLE public.item_statuses
  DROP CONSTRAINT IF EXISTS item_status_rating_range;
ALTER TABLE public.item_statuses
  ADD CONSTRAINT item_status_rating_range
    CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);

COMMENT ON COLUMN public.item_statuses.rating IS
  'The member''s own 1-5 rating. NULL means not rated. Personal: written only by its owner, readable by the group, and untouched when the status changes.';

-- Bring along every rating given so far. A rating already here wins, so running
-- the file twice never overwrites a newer one.
INSERT INTO public.item_statuses (media_item_id, user_id, status, rating)
SELECT cr.media_item_id, cr.user_id, 'completed'::item_status, cr.rating
FROM public.consumption_records cr
WHERE cr.rating IS NOT NULL
ON CONFLICT (media_item_id, user_id)
  DO UPDATE SET rating = COALESCE(item_statuses.rating, EXCLUDED.rating);

COMMENT ON COLUMN public.consumption_records.rating IS
  'No longer read or written: see item_statuses.rating (2026-12-26).';

-- RLS / privileges: nothing changes. item_statuses already lets a member write
-- only their own row and lets the group read it.

-- Verify (optional):
--   SELECT rating, count(*) FROM public.item_statuses GROUP BY 1 ORDER BY 1;
