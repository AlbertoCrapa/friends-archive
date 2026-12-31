-- ============================================================================
-- THE FRIENDS ARCHIVE — Ceilings on what one member can write      (2026-12-31)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Idempotent. Touches no
-- existing row and only looks at new ones.
--
-- WHY: a member can talk to the database without the app, so a script could fill
-- it. Nobody using the app gets near these numbers.
--   a group holds at most 10,000 titles
--   a member writes at most 300 comments under one title
--   a title's details weigh at most 64 KB
-- They count what is there, not when it was written: a date can be made up.
-- ============================================================================

create or replace function public.limit_titles()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from (select distinct group_id from added) a
              where (select count(*) from public.media_items m where m.group_id = a.group_id) > 10000) then
    raise exception 'group_is_full';
  end if;
  if exists (select 1 from added where pg_column_size(metadata) > 65536) then raise exception 'title_too_big'; end if;
  return null;
end;
$$;

create or replace function public.limit_title_size()
returns trigger language plpgsql set search_path = public as $$
begin
  if pg_column_size(new.metadata) > 65536 then raise exception 'title_too_big'; end if;
  return new;
end;
$$;

create or replace function public.limit_comments()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from (select distinct media_item_id, author_id from added) a
              where (select count(*) from public.comments c where c.media_item_id = a.media_item_id and c.author_id = a.author_id) > 300) then
    raise exception 'too_many_comments';
  end if;
  return null;
end;
$$;

revoke execute on function public.limit_titles() from public, anon, authenticated;
revoke execute on function public.limit_title_size() from public, anon, authenticated;
revoke execute on function public.limit_comments() from public, anon, authenticated;

-- Once per statement, so an import of a thousand titles counts once.
drop trigger if exists trg_limit_titles on public.media_items;
create trigger trg_limit_titles after insert on public.media_items
  referencing new table as added for each statement execute function public.limit_titles();

drop trigger if exists trg_limit_title_size on public.media_items;
create trigger trg_limit_title_size before update of metadata on public.media_items
  for each row execute function public.limit_title_size();

drop trigger if exists trg_limit_comments on public.comments;
create trigger trg_limit_comments after insert on public.comments
  referencing new table as added for each statement execute function public.limit_comments();
