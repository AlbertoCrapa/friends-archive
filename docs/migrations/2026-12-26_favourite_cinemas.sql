-- ============================================================================
-- THE FRIEND ARCHIVE — Favourite cinemas                           (2026-12-26)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Additive and idempotent,
-- and safe before or after the deploy: until it has run nobody has favourites.
--
-- PRIVATE on purpose: the cinemas you go to say where you live. Each member
-- reads and edits only their own rows, on their profile page too.
-- ============================================================================

create table if not exists public.favourite_cinemas (
  user_id    uuid not null references auth.users (id) on delete cascade,
  -- The app's cinema id: its own position, "45.46220_9.18558" (lib/cinemas.ts).
  cinema_id  text not null check (cinema_id ~ '^-?\d{1,2}\.\d{5}_-?\d{1,3}\.\d{5}$'),
  name       text not null check (char_length(name) between 1 and 200),
  address    text check (char_length(address) <= 300),
  image      text check (image like 'https://%' and char_length(image) <= 1000),
  -- Set when the cinema sells through WebTic: that is what gives showtimes.
  webtic_id  integer check (webtic_id > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, cinema_id)
);

alter table public.favourite_cinemas enable row level security;
revoke all on public.favourite_cinemas from anon;
grant select, insert, delete on public.favourite_cinemas to authenticated;

drop policy if exists "favourite_cinemas own read" on public.favourite_cinemas;
create policy "favourite_cinemas own read" on public.favourite_cinemas
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "favourite_cinemas own insert" on public.favourite_cinemas;
create policy "favourite_cinemas own insert" on public.favourite_cinemas
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "favourite_cinemas own delete" on public.favourite_cinemas;
create policy "favourite_cinemas own delete" on public.favourite_cinemas
  for delete to authenticated using (user_id = (select auth.uid()));

-- A sane cap, in a trigger: a policy that reads its own table recurses.
create or replace function public.cap_favourite_cinemas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.favourite_cinemas f where f.user_id = new.user_id) >= 30 then
    raise exception 'favourite_cinemas_limit';
  end if;
  return new;
end;
$$;
revoke execute on function public.cap_favourite_cinemas() from public, anon, authenticated;

drop trigger if exists trg_cap_favourite_cinemas on public.favourite_cinemas;
create trigger trg_cap_favourite_cinemas
  before insert on public.favourite_cinemas
  for each row execute function public.cap_favourite_cinemas();
