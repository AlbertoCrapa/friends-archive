-- ============================================================================
-- THE FRIENDS ARCHIVE — Nudges about any title                    (2026-12-31)
--
-- Run this ENTIRE block in the Supabase SQL Editor, after 2026-12-31_nudges.sql.
-- Idempotent. Adds one column; nudges already sent stay as they are.
--
-- WHAT: a friend can be nudged about a title that is in no group (from Home,
-- Search, a person's page). The rules move into nudge_people(), used by both
-- ways of sending, so one is not a way around the other: the same title counts
-- as the same wherever it was sent from. And an evening together no longer needs
-- a day: without one it means "one of these days", and a yes lasts a month.
-- ============================================================================

-- "tmdb:movie:693134": the title itself, whichever group holds it.
alter table public.nudges add column if not exists external_id text;

-- The rules. Called only by the two functions below, which say who is asking about what.
create or replace function public.nudge_people(
  p_me uuid, p_item uuid, p_work jsonb, p_to uuid[], p_kind text, p_note text, p_days date[], p_offers uuid[], p_tone text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ext    text := p_work ->> 'external_id';
  v_offers jsonb := '[]';
  v_sent   integer;
begin
  if coalesce(array_length(p_to, 1), 0) not between 1 and 50 then raise exception 'nobody_chosen'; end if;
  if p_kind = 'together' and (coalesce(cardinality(p_days), 0) > 5
     or exists (select 1 from unnest(p_days) d where d is null or d < current_date - 1 or d > current_date + 60)) then
    raise exception 'bad_days';
  end if;
  if p_kind = 'swap' then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'type', m.type, 'image', m.image_url)), '[]') into v_offers
      from public.media_items m
     where m.id = any (p_offers) and m.id is distinct from p_item and m.external_id is distinct from coalesce(v_ext, '') and public.is_group_member(m.group_id, p_me);
    if jsonb_array_length(v_offers) not between 1 and 3 then raise exception 'bad_offers'; end if;
  end if;
  -- One send at a time for each sender: two at once would each miss the other.
  perform pg_advisory_xact_lock(hashtext('nudge' || p_me::text));
  -- A person sends a handful, a loop does not.
  if (select count(*) from public.nudges where sender_id = p_me and created_at > now() - interval '1 day') + array_length(p_to, 1) > 50 then
    raise exception 'too_many';
  end if;

  -- An old one nobody answered makes room for a new one.
  update public.nudges set status = 'declined'
   where sender_id = p_me and (item_id = p_item or external_id = v_ext) and recipient_id = any (p_to) and status = 'open'
     and (created_at < now() - interval '14 days' or (kind = 'together' and cardinality(days) > 0 and not exists (select 1 from unnest(days) d where d >= current_date)));

  insert into public.nudges (sender_id, recipient_id, kind, item_id, external_id, work, note, days, offers, tone)
  select p_me, u.id, p_kind, p_item, v_ext, p_work,
         nullif(btrim(left(p_note, 80)), ''),
         case when p_kind = 'together' then coalesce((select array_agg(distinct d order by d) from unnest(p_days) d), '{}') else '{}' end,
         v_offers,
         case when p_kind in ('for', 'swap') and p_tone in ('plum', 'green', 'gold', 'sea', 'rose') then p_tone end
    from (select distinct unnest(p_to) as id) u
   where u.id <> p_me
     and exists (select 1 from public.group_members a join public.group_members b on a.group_id = b.group_id
                  where a.user_id = p_me and b.user_id = u.id)
     -- Finished, or not interested, in whichever group they said so.
     and not exists (select 1 from public.consumption_records c join public.media_items m on m.id = c.media_item_id
                      where c.user_id = u.id and (m.id = p_item or m.external_id = v_ext))
     and not exists (select 1 from public.item_statuses s join public.media_items m on m.id = s.media_item_id
                      where s.user_id = u.id and s.status::text = 'not_interested' and (m.id = p_item or m.external_id = v_ext))
     and not exists (select 1 from public.nudges n where n.sender_id = p_me and n.recipient_id = u.id
                      and ((n.item_id = p_item or n.external_id = v_ext) and n.created_at > now() - interval '30 days'
                        or n.kind = p_kind and n.status in ('open', 'declined') and n.created_at > now() - interval '3 days'))
     and (select count(*) from public.nudges n where n.sender_id = p_me and n.recipient_id = u.id
             and n.status in ('open', 'declined') and n.created_at > now() - interval '7 days') < 5
     and (select count(*) from public.nudges n where n.sender_id = p_me and n.recipient_id = u.id
             and n.status = 'declined' and n.answered_at > now() - interval '14 days') < 3
  on conflict do nothing;
  get diagnostics v_sent = row_count;
  return v_sent;
end;
$$;
revoke execute on function public.nudge_people(uuid, uuid, jsonb, uuid[], text, text, date[], uuid[], text) from public, anon, authenticated;

-- About a title of one of your groups. Same name and arguments as before.
create or replace function public.send_nudge(
  p_item uuid, p_to uuid[], p_kind text, p_note text default null, p_days date[] default '{}', p_offers uuid[] default '{}', p_tone text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_me   uuid := auth.uid();
  v_item public.media_items%rowtype;
begin
  if v_me is null then raise exception 'not_signed_in'; end if;
  select * into v_item from public.media_items where id = p_item;
  if not found or not public.is_group_member(v_item.group_id, v_me) then raise exception 'not_allowed'; end if;
  return public.nudge_people(v_me, p_item,
    jsonb_build_object('title', v_item.title, 'type', v_item.type, 'image', v_item.image_url, 'since', v_item.created_at, 'external_id', v_item.external_id),
    p_to, p_kind, p_note, p_days, p_offers, p_tone);
end;
$$;

-- About any title. p_work comes from the sender, so only its known parts are kept, each checked.
create or replace function public.send_nudge_work(
  p_work jsonb, p_to uuid[], p_kind text, p_note text default null, p_days date[] default '{}', p_offers uuid[] default '{}', p_tone text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := auth.uid();
  v_title text := btrim(p_work ->> 'title');
  v_image text := p_work ->> 'image';
begin
  if v_me is null then raise exception 'not_signed_in'; end if;
  if p_kind is null or p_kind not in ('for', 'together', 'swap')
     or coalesce(char_length(v_title), 0) not between 1 and 300
     or coalesce(p_work ->> 'type', '') not in ('movie', 'tv_series', 'book', 'video_game')
     or coalesce(p_work ->> 'external_id', '') !~ '^[a-z]+:[a-z]+:[A-Za-z0-9_-]{1,64}$' then
    raise exception 'bad_work';
  end if;
  if char_length(v_image) > 500 or v_image !~ '^https://(image\.tmdb\.org|covers\.openlibrary\.org|media\.rawg\.io)/' then v_image := null; end if;
  return public.nudge_people(v_me, null,
    jsonb_build_object('title', v_title, 'type', p_work ->> 'type', 'image', v_image, 'external_id', p_work ->> 'external_id',
      'year', case when p_work ->> 'year' ~ '^[0-9]{4}$' then (p_work ->> 'year')::int end),
    p_to, p_kind, p_note, p_days, p_offers, p_tone);
end;
$$;

revoke execute on function public.send_nudge(uuid, uuid[], text, text, date[], uuid[], text) from public, anon;
revoke execute on function public.send_nudge_work(jsonb, uuid[], text, text, date[], uuid[], text) from public, anon;
grant execute on function public.send_nudge(uuid, uuid[], text, text, date[], uuid[], text) to authenticated;
grant execute on function public.send_nudge_work(jsonb, uuid[], text, text, date[], uuid[], text) to authenticated;

-- Answer: the same as before, but for a missing day ---------------------------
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
    -- No evening was named: there is none to pick.
    if v.kind = 'together' and (case when cardinality(v.days) = 0 then p_day is not null else p_day is null or not p_day = any (v.days) end) then raise exception 'bad_day'; end if;
    if v.kind = 'swap' and (p_trade is null or not v.offers @> jsonb_build_array(jsonb_build_object('id', p_trade))) then raise exception 'bad_trade'; end if;
    update public.nudges
       set status = 'accepted', answered_at = now(),
           due = case when v.kind = 'together' then coalesce(p_day, current_date + 30) else current_date + 14 end,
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
revoke execute on function public.answer_nudge(uuid, text, date, uuid) from public, anon;
grant execute on function public.answer_nudge(uuid, text, date, uuid) to authenticated;

-- Finishing the title closes the nudge, in whichever group they finish it -------
create or replace function public.close_nudges_on_finish()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ext text;
begin
  select external_id into v_ext from public.media_items where id = new.media_item_id;
  insert into public.notifications (user_id, actor_id, type, payload)
  select i.sender_id, i.recipient_id, 'generic', jsonb_build_object('title', p.nickname || ' finished ' || (i.work ->> 'title'))
    from public.nudges i join public.profiles p on p.id = i.recipient_id
   where i.recipient_id = new.user_id and (i.item_id = new.media_item_id or i.external_id = v_ext) and i.status = 'accepted';
  update public.nudges set status = 'done'
   where recipient_id = new.user_id and (item_id = new.media_item_id or external_id = v_ext) and status in ('open', 'accepted');
  update public.nudges set sender_done = true
   where sender_id = new.user_id and trade_id = new.media_item_id and status in ('accepted', 'done');
  return new;
exception when others then
  -- Marking a title as finished must work whatever happens here.
  return new;
end;
$$;
revoke execute on function public.close_nudges_on_finish() from public, anon, authenticated;
