-- ============================================================================
-- THE FRIEND ARCHIVE — Favourite people                            (2026-12-10)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Additive and idempotent.
--
-- People (TMDB person ids) a user follows. Private: each user sees and edits
-- only their own rows. Home shows the new work of the 10 most recent ones.
-- ============================================================================

create table if not exists public.favourite_people (
  user_id    uuid not null references auth.users (id) on delete cascade,
  person_id  integer not null check (person_id > 0),
  name       text not null check (char_length(name) between 1 and 200),
  photo      text check (photo is null or photo like 'https://image.tmdb.org/%'),
  created_at timestamptz not null default now(),
  primary key (user_id, person_id)
);

alter table public.favourite_people enable row level security;

drop policy if exists "favourite_people own read" on public.favourite_people;
create policy "favourite_people own read" on public.favourite_people
  for select using (user_id = (select auth.uid()));

drop policy if exists "favourite_people own insert" on public.favourite_people;
create policy "favourite_people own insert" on public.favourite_people
  for insert with check (user_id = (select auth.uid()));

-- A sane cap: Home reads at most 10, nobody needs thousands. In a trigger, not
-- in the policy: a policy that reads its own table recurses and every insert fails.
create or replace function public.cap_favourite_people()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.favourite_people f where f.user_id = new.user_id) >= 200 then
    raise exception 'favourite_people_limit';
  end if;
  return new;
end;
$$;
revoke execute on function public.cap_favourite_people() from public, anon, authenticated;

drop trigger if exists trg_cap_favourite_people on public.favourite_people;
create trigger trg_cap_favourite_people
  before insert on public.favourite_people
  for each row execute function public.cap_favourite_people();

drop policy if exists "favourite_people own delete" on public.favourite_people;
create policy "favourite_people own delete" on public.favourite_people
  for delete using (user_id = (select auth.uid()));
