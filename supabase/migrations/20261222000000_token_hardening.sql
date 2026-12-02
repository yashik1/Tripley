-- Stronger codes for public trip links and private booking-email addresses.
--
-- * Public links (/s/<code>) were 16 hex characters (64 bits). New links get
--   32 (128 bits), built only from the random part of two random UUIDs
--   (gen_random_uuid() uses Postgres's cryptographically secure generator).
-- * Links made before this keep working for 30 days, then stop: expires_at
--   is set on them here, and shared_trip() treats an expired link exactly like
--   one that never existed or was turned off. New links don't expire; whoever
--   made them (or the trip's organizer) can turn them off at any time.
-- * Booking-email address tokens were 24 hex (96 bits); new ones get 32.
--   Existing addresses keep working: they're private, and "New address"
--   replaces one.
--
-- Forward-only and additive.

-- 32 hex characters (128 random bits): the random nibbles of two v4 UUIDs.
-- In a UUID's 32 hex digits, digit 13 is the version (4) and digit 17 holds
-- the variant; the other 30 are random. 16 random digits from each UUID.
create or replace function public.random_hex32()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr(h, 1, 12) || substr(h, 14, 3) || substr(h, 18, 1), '')
  from (select replace(gen_random_uuid()::text, '-', '') as h from generate_series(1, 2)) u
$$;
revoke execute on function public.random_hex32() from public, anon, authenticated;

-- Public links: 32 hex from now on; old 16-hex links last 30 more days.
alter table public.trip_shares add column if not exists expires_at timestamptz;
alter table public.trip_shares drop constraint if exists trip_shares_code_check;
alter table public.trip_shares drop constraint if exists trip_shares_code_format;
alter table public.trip_shares add constraint trip_shares_code_format check (code ~ '^([0-9a-f]{16}|[0-9a-f]{32})$');
update public.trip_shares
  set expires_at = now() + interval '30 days'
  where length(code) = 16 and revoked_at is null and expires_at is null;

create or replace function public.new_share_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select public.random_hex32()
$$;
revoke execute on function public.new_share_code() from public, anon, authenticated;

-- What the public page shows. Unknown, turned-off and expired links all give
-- null, so the page can't tell them apart (nothing to learn by guessing).
create or replace function public.shared_trip(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_share public.trip_shares%rowtype;
  v_trip public.trips%rowtype;
  v_plan jsonb;
  v_stops int;
  v_photos text[];
begin
  if p_code is null or p_code !~ '^([0-9a-f]{16}|[0-9a-f]{32})$' then
    return null;
  end if;
  select * into v_share from public.trip_shares
  where code = p_code and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then
    return null;
  end if;
  select * into v_trip from public.trips where id = v_share.trip_id;
  if not found then
    return null;
  end if;

  -- Stops that are fine to publish: no stays, transport, notes or free time,
  -- and nothing made from a booking.
  with stops as (
    select i.day, i.position, i.title
    from public.itinerary_items i
    where i.trip_id = v_trip.id
      and (i.kind is null or i.kind in ('activity', 'food', 'event'))
      and not exists (select 1 from public.trip_bookings b where b.itinerary_item_id = i.id)
  ),
  numbered as (
    select s.*,
      case when v_trip.starts_on is not null and s.day >= v_trip.starts_on then (s.day - v_trip.starts_on) + 1
           else dense_rank() over (order by s.day)::int end as n
    from stops s
  ),
  days as (
    select n, min(day) as day, jsonb_agg(title order by day, position, title) as titles
    from (select * from numbered order by day, position limit 60) x
    group by n
  )
  select
    (select count(*) from stops),
    coalesce(jsonb_agg(jsonb_build_object('day', d.n, 'date', case when v_share.show_dates then d.day end, 'stops', d.titles) order by d.n), '[]'::jsonb)
  into v_stops, v_plan
  from days d;

  -- The chosen photos that still exist, in the order they were chosen.
  select coalesce(array_agg(p order by o), '{}') into v_photos
  from unnest(v_share.photo_paths) with ordinality as u (p, o)
  where exists (select 1 from public.post_photos pp where pp.trip_id = v_trip.id and pp.path = p)
     or exists (select 1 from public.trip_memories m where m.trip_id = v_trip.id and p = any (m.photo_paths))
     or exists (select 1 from public.trip_places pl where pl.trip_id = v_trip.id and pl.photo_path = p);

  return jsonb_build_object(
    'code', v_share.code,
    'name', v_trip.name,
    'destination', v_trip.destination,
    'theme', v_trip.theme,
    'place_photo', case when v_trip.place_photo_url is not null and not v_trip.place_photo_off then
      jsonb_build_object('url', v_trip.place_photo_url, 'page', v_trip.place_photo_page, 'credit', v_trip.place_photo_credit) end,
    'starts_on', case when v_share.show_dates then v_trip.starts_on end,
    'ends_on', case when v_share.show_dates then v_trip.ends_on end,
    'days', case when v_trip.starts_on is not null and v_trip.ends_on is not null then (v_trip.ends_on - v_trip.starts_on) + 1 end,
    'stops', v_stops,
    'plan', case when v_share.show_plan then v_plan else null end,
    'photos', to_jsonb(v_photos),
    'shared_at', v_share.created_at
  );
end;
$$;
revoke execute on function public.shared_trip(text) from public, anon, authenticated;
grant execute on function public.shared_trip(text) to service_role;

-- Booking-email addresses: 32 hex for new ones; 24-hex ones keep working.
alter table public.trip_inboxes drop constraint if exists trip_inboxes_token_check;
alter table public.trip_inboxes drop constraint if exists trip_inboxes_token_format;
alter table public.trip_inboxes add constraint trip_inboxes_token_format check (token ~ '^([0-9a-f]{24}|[0-9a-f]{32})$');

create or replace function public.new_inbox_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select public.random_hex32()
$$;
revoke execute on function public.new_inbox_token() from public, anon, authenticated;

-- The claim accepts both address lengths (copied from 20261210000000_email_bookings.sql;
-- only the token check changes).
create or replace function public.email_inbox_claim(p_token text, p_message_id text, p_daily_limit int default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inbox public.trip_inboxes%rowtype;
  v_trip public.trips%rowtype;
  v_count int;
  v_inserted int;
begin
  if p_token is null or p_token !~ '^([0-9a-f]{24}|[0-9a-f]{32})$' then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into v_inbox from public.trip_inboxes where token = p_token;
  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;
  if not public.is_member_of(v_inbox.trip_id, v_inbox.user_id) then
    delete from public.trip_inboxes where token = p_token;
    return jsonb_build_object('status', 'unknown');
  end if;
  if coalesce(btrim(p_message_id), '') = '' or char_length(p_message_id) > 200 then
    return jsonb_build_object('status', 'unknown');
  end if;

  delete from public.inbox_events where user_id = v_inbox.user_id and received_at < now() - interval '30 days';
  insert into public.inbox_events (user_id, trip_id, message_id)
  values (v_inbox.user_id, v_inbox.trip_id, btrim(p_message_id))
  on conflict (user_id, message_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('status', 'duplicate');
  end if;

  if not public.trip_is_active(v_inbox.trip_id) then
    return jsonb_build_object('status', 'trip_closed', 'trip_id', v_inbox.trip_id, 'user_id', v_inbox.user_id);
  end if;
  select count(*) into v_count from public.inbox_events
    where user_id = v_inbox.user_id and received_at > now() - interval '1 day';
  if v_count > greatest(coalesce(p_daily_limit, 20), 1) then
    return jsonb_build_object('status', 'too_many', 'trip_id', v_inbox.trip_id, 'user_id', v_inbox.user_id,
      'first', v_count = greatest(coalesce(p_daily_limit, 20), 1) + 1);
  end if;

  select * into v_trip from public.trips where id = v_inbox.trip_id;
  return jsonb_build_object(
    'status', 'ok',
    'trip_id', v_inbox.trip_id,
    'user_id', v_inbox.user_id,
    'context', concat_ws(', ',
      coalesce(nullif(btrim(v_trip.destination), ''), v_trip.name),
      case when v_trip.starts_on is not null then v_trip.starts_on::text || coalesce(' to ' || v_trip.ends_on::text, '') end)
  );
end;
$$;
revoke execute on function public.email_inbox_claim(text, text, int) from public, anon, authenticated;
grant execute on function public.email_inbox_claim(text, text, int) to service_role;
