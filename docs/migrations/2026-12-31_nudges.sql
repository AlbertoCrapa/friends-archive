-- ============================================================================
-- THE FRIENDS ARCHIVE — Nudges                                    (2026-12-31)
--
-- Run this ENTIRE block in the Supabase SQL Editor. Additive and idempotent:
-- one new table, three functions, one trigger. No existing row is changed, and
-- it is safe before or after the deploy (until it has run, the app hides it).
--
-- WHAT: a member asks a friend to watch a title of a shared list.
--   for        "I think you'll love this"
--   together   on one of the evenings offered
--   swap       "I watch one of these if you watch this"
--   forgotten  "this has been on your list for months"
--
-- PRIVATE: only the two of them can read it, and the sender cannot see that an
-- nudge was turned down or is unanswered, only that it was accepted.
--
-- Depends on: profiles, group_members, media_items, consumption_records,
-- notifications (2026-12-10, the 'generic' kind).
-- ============================================================================

create table if not exists public.nudges (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles (id) on delete cascade,
  recipient_id  uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('for', 'together', 'swap', 'forgotten')),
  status        text not null default 'open' check (status in ('open', 'accepted', 'declined', 'done')),
  item_id       uuid references public.media_items (id) on delete cascade,
  -- As it was when sent: { title, type, image, since }. The friend may be in another group.
  work          jsonb not null,
  note          text check (char_length(note) <= 80),
  -- Together: the evenings offered, then the one chosen.
  days          date[] not null default '{}',
  -- Swap: what the sender offers to watch, [{ id, title, type, image }], then the one chosen.
  offers        jsonb not null default '[]',
  trade_id      uuid references public.media_items (id) on delete set null,
  sender_done   boolean not null default false,
  due           date,
  created_at    timestamptz not null default now(),
  answered_at   timestamptz,
  check (sender_id <> recipient_id)
);

-- The background the sender picked (for, swap). Null: the usual one of its kind.
alter table public.nudges add column if not exists tone text check (tone in ('plum', 'green', 'gold', 'sea', 'rose'));

create index if not exists idx_nudges_recipient on public.nudges (recipient_id, status);
create index if not exists idx_nudges_sender on public.nudges (sender_id, created_at desc);
-- One waiting nudge per friend and title.
create unique index if not exists idx_nudges_one_open
  on public.nudges (sender_id, recipient_id, item_id) where status = 'open';

alter table public.nudges enable row level security;
revoke all on public.nudges from anon, authenticated;
grant select on public.nudges to authenticated;

drop policy if exists "nudges recipient read" on public.nudges;
create policy "nudges recipient read" on public.nudges
  for select to authenticated using (recipient_id = (select auth.uid()));

drop policy if exists "nudges sender read accepted" on public.nudges;
create policy "nudges sender read accepted" on public.nudges
  for select to authenticated using (sender_id = (select auth.uid()) and status in ('accepted', 'done'));

-- Send ------------------------------------------------------------------------
-- Returns how many friends it was sent to. Someone who has finished the title,
-- turned it down as "not interested" or already has this nudge is left out.
-- So is a friend you have nudged enough. For each friend:
--   one waiting nudge of each kind, so an evening at the cinema and a tip can
--     both be there; the next of that kind after 3 days, or at once after a yes
--   the same title again only after 30 days
--   at most 5 a week that were not a yes
--   three "not now" in two weeks: a two week rest
-- By time and not by answer, so what is refused never tells you they said no.
drop function if exists public.send_nudge(uuid, uuid[], text, text, date[], uuid[]); -- an earlier draft of this file
create or replace function public.send_nudge(
  p_item uuid, p_to uuid[], p_kind text, p_note text default null, p_days date[] default '{}', p_offers uuid[] default '{}', p_tone text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_me     uuid := auth.uid();
  v_item   public.media_items%rowtype;
  v_offers jsonb := '[]';
  v_sent   integer;
begin
  if v_me is null then raise exception 'not_signed_in'; end if;
  select * into v_item from public.media_items where id = p_item;
  if not found or not public.is_group_member(v_item.group_id, v_me) then raise exception 'not_allowed'; end if;
  if coalesce(array_length(p_to, 1), 0) not between 1 and 50 then raise exception 'nobody_chosen'; end if;
  if p_kind = 'together' and (coalesce(array_length(p_days, 1), 0) not between 1 and 5
     or exists (select 1 from unnest(p_days) d where d is null or d < current_date - 1 or d > current_date + 60)) then
    raise exception 'bad_days';
  end if;
  if p_kind = 'swap' then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'type', m.type, 'image', m.image_url)), '[]') into v_offers
      from public.media_items m
     where m.id = any (p_offers) and m.id <> p_item and public.is_group_member(m.group_id, v_me);
    if jsonb_array_length(v_offers) not between 1 and 3 then raise exception 'bad_offers'; end if;
  end if;
  -- One send at a time for each sender: two at once would each miss the other.
  perform pg_advisory_xact_lock(hashtext('nudge' || v_me::text));
  -- A person sends a handful, a loop does not.
  if (select count(*) from public.nudges where sender_id = v_me and created_at > now() - interval '1 day') + array_length(p_to, 1) > 50 then
    raise exception 'too_many';
  end if;

  -- An old one nobody answered makes room for a new one.
  update public.nudges set status = 'declined'
   where sender_id = v_me and item_id = p_item and recipient_id = any (p_to) and status = 'open'
     and (created_at < now() - interval '14 days' or (kind = 'together' and not exists (select 1 from unnest(days) d where d >= current_date)));

  insert into public.nudges (sender_id, recipient_id, kind, item_id, work, note, days, offers, tone)
  select v_me, u.id, p_kind, p_item,
         jsonb_build_object('title', v_item.title, 'type', v_item.type, 'image', v_item.image_url, 'since', v_item.created_at),
         nullif(btrim(left(p_note, 80)), ''),
         case when p_kind = 'together' then (select array_agg(distinct d order by d) from unnest(p_days) d) else '{}' end,
         v_offers,
         case when p_kind in ('for', 'swap') and p_tone in ('plum', 'green', 'gold', 'sea', 'rose') then p_tone end
    from (select distinct unnest(p_to) as id) u
   where u.id <> v_me
     and exists (select 1 from public.group_members a join public.group_members b on a.group_id = b.group_id
                  where a.user_id = v_me and b.user_id = u.id)
     and not exists (select 1 from public.consumption_records c where c.media_item_id = p_item and c.user_id = u.id)
     and not exists (select 1 from public.item_statuses s where s.media_item_id = p_item and s.user_id = u.id and s.status::text = 'not_interested')
     and not exists (select 1 from public.nudges n where n.sender_id = v_me and n.recipient_id = u.id
                      and (n.item_id = p_item and n.created_at > now() - interval '30 days'
                        or n.kind = p_kind and n.status in ('open', 'declined') and n.created_at > now() - interval '3 days'))
     and (select count(*) from public.nudges n where n.sender_id = v_me and n.recipient_id = u.id
             and n.status in ('open', 'declined') and n.created_at > now() - interval '7 days') < 5
     and (select count(*) from public.nudges n where n.sender_id = v_me and n.recipient_id = u.id
             and n.status = 'declined' and n.answered_at > now() - interval '14 days') < 3
  on conflict do nothing;
  get diagnostics v_sent = row_count;
  return v_sent;
end;
$$;

-- Answer ----------------------------------------------------------------------
-- p_answer: accept | decline (also: let an accepted one go) | done
create or replace function public.answer_nudge(p_id uuid, p_answer text, p_day date default null, p_trade uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v    public.nudges%rowtype;
  v_me text;
begin
  select * into v from public.nudges where id = p_id and recipient_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  select nickname into v_me from public.profiles where id = v.recipient_id;

  if p_answer = 'decline' and v.status in ('open', 'accepted') then
    update public.nudges set status = 'declined', answered_at = now() where id = p_id;
  elsif p_answer = 'accept' and v.status = 'open' then
    if v.kind = 'together' and (p_day is null or not p_day = any (v.days)) then raise exception 'bad_day'; end if;
    if v.kind = 'swap' and (p_trade is null or not v.offers @> jsonb_build_array(jsonb_build_object('id', p_trade))) then raise exception 'bad_trade'; end if;
    update public.nudges
       set status = 'accepted', answered_at = now(),
           due = case when v.kind = 'together' then p_day else current_date + 14 end,
           -- The offered title may have been deleted since.
           trade_id = case when v.kind = 'swap' then (select m.id from public.media_items m where m.id = p_trade) end,
           offers = case when v.kind = 'swap'
                         then (select jsonb_agg(o) from jsonb_array_elements(v.offers) o where o ->> 'id' = p_trade::text) else v.offers end
     where id = p_id;
    insert into public.notifications (user_id, actor_id, type, payload)
    values (v.sender_id, v.recipient_id, 'generic', jsonb_build_object('title', v_me || ' is in: ' || (v.work ->> 'title'), 'href', '/dashboard'));
  elsif p_answer = 'done' and v.status = 'accepted' then
    update public.nudges set status = 'done' where id = p_id;
    insert into public.notifications (user_id, actor_id, type, payload)
    values (v.sender_id, v.recipient_id, 'generic', jsonb_build_object('title', v_me || ' finished ' || (v.work ->> 'title')));
  else
    raise exception 'too_late';
  end if;
end;
$$;

revoke execute on function public.send_nudge(uuid, uuid[], text, text, date[], uuid[], text) from public, anon;
revoke execute on function public.answer_nudge(uuid, text, date, uuid) from public, anon;
grant execute on function public.send_nudge(uuid, uuid[], text, text, date[], uuid[], text) to authenticated;
grant execute on function public.answer_nudge(uuid, text, date, uuid) to authenticated;

-- Finishing the title in the archive closes the nudge by itself ----------------
create or replace function public.close_nudges_on_finish()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, actor_id, type, payload)
  select i.sender_id, i.recipient_id, 'generic', jsonb_build_object('title', p.nickname || ' finished ' || (i.work ->> 'title'))
    from public.nudges i join public.profiles p on p.id = i.recipient_id
   where i.recipient_id = new.user_id and i.item_id = new.media_item_id and i.status = 'accepted';
  update public.nudges set status = 'done'
   where recipient_id = new.user_id and item_id = new.media_item_id and status in ('open', 'accepted');
  update public.nudges set sender_done = true
   where sender_id = new.user_id and trade_id = new.media_item_id and status in ('accepted', 'done');
  return new;
exception when others then
  -- Marking a title as finished must work whatever happens here.
  return new;
end;
$$;
revoke execute on function public.close_nudges_on_finish() from public, anon, authenticated;

drop trigger if exists trg_close_nudges_on_finish on public.consumption_records;
create trigger trg_close_nudges_on_finish
  after insert on public.consumption_records
  for each row execute function public.close_nudges_on_finish();
