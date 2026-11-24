-- "Add to calendar": a private calendar link per person, which calendar apps
-- (Google Calendar, Apple Calendar, Outlook) subscribe to and refresh.
--
-- * calendar_tokens: one random token per person (64 hex characters). Only
--   its owner reads it (so Profile can show the link again); nobody else, and
--   it can be replaced at any time (the old link stops working).
-- * calendar_feed(token, trip): what the web server turns into an .ics file at
--   /cal/<token>.ics. Callable signed out (a calendar app has no sign-in): the
--   token is the key. It returns, for the token's owner and only trips they are
--   on now: each dated trip, the plan's stops, and bookings that aren't private
--   plus their own private ones. Nothing for an unknown token.
-- * Deleting an account deletes its token.
--
-- Forward-only and additive.

create table if not exists public.calendar_tokens (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table public.calendar_tokens enable row level security;
drop policy if exists "calendar tokens: only yours" on public.calendar_tokens;
create policy "calendar tokens: only yours"
  on public.calendar_tokens for select to authenticated
  using (user_id = auth.uid());
revoke all on public.calendar_tokens from public, anon, authenticated;
grant select on public.calendar_tokens to authenticated;

-- 64 hex characters from two random UUIDs (about 244 random bits; md5 only
-- spreads them over the characters).
create or replace function public.new_calendar_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select md5(gen_random_uuid()::text || clock_timestamp()::text) || md5(gen_random_uuid()::text || random()::text)
$$;

-- The caller's calendar token, made on first use.
create or replace function public.my_calendar_link()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select c.token into v_token from public.calendar_tokens c where c.user_id = v_uid;
  if v_token is null then
    insert into public.calendar_tokens (user_id, token) values (v_uid, public.new_calendar_token())
    on conflict (user_id) do nothing;
    select c.token into v_token from public.calendar_tokens c where c.user_id = v_uid;
  end if;
  return v_token;
end;
$$;

-- A new token: the old link stops working.
create or replace function public.reset_calendar_link()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := public.new_calendar_token();
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  insert into public.calendar_tokens (user_id, token) values (v_uid, v_token)
  on conflict (user_id) do update set token = excluded.token, created_at = now();
  return v_token;
end;
$$;

-- The events for a token (and optionally one of its trips), as a JSON array:
-- {kind: trip|stop|booking, id, trip_id, trip_name, title, start_day, start_time,
--  end_day, end_time, location, notes, reference}. Days are YYYY-MM-DD, times
--  HH:MM, both local to the trip. At most 2000 events.
create or replace function public.calendar_feed(p_token text, p_trip uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return '[]'::jsonb;
  end if;
  select c.user_id into v_uid from public.calendar_tokens c where c.token = p_token;
  if v_uid is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    with my_trips as (
      select t.* from public.trips t
      join public.trip_members m on m.trip_id = t.id and m.user_id = v_uid
      where p_trip is null or t.id = p_trip
    ),
    events as (
      select 'trip' as kind, t.id, t.id as trip_id, t.name as trip_name, t.name as title,
             t.starts_on as start_day, null::time as start_time, coalesce(t.ends_on, t.starts_on) as end_day, null::time as end_time,
             t.destination as location, null::text as notes, null::text as reference
      from my_trips t
      where t.starts_on is not null
      union all
      select 'stop', i.id, t.id, t.name, i.title,
             i.day, i.starts_at, i.day, i.ends_at,
             coalesce(nullif(btrim(concat_ws(', ', i.place_name, i.address)), ''), null), left(i.notes, 1000), null
      from public.itinerary_items i
      join my_trips t on t.id = i.trip_id
      union all
      select 'booking', b.id, t.id, t.name, b.title,
             b.start_day, b.start_time, coalesce(b.end_day, b.start_day), b.end_time,
             coalesce(b.address, nullif(concat_ws(' → ', b.from_place, b.to_place), '')), left(b.notes, 1000), b.reference
      from public.trip_bookings b
      join my_trips t on t.id = b.trip_id
      where b.start_day is not null and (not b.private or b.created_by = v_uid)
    )
    select jsonb_agg(jsonb_build_object(
      'kind', e.kind, 'id', e.id, 'trip_id', e.trip_id, 'trip_name', e.trip_name, 'title', e.title,
      'start_day', e.start_day, 'start_time', to_char(e.start_time, 'HH24:MI'),
      'end_day', e.end_day, 'end_time', to_char(e.end_time, 'HH24:MI'),
      'location', e.location, 'notes', e.notes, 'reference', e.reference
    ) order by e.start_day, e.start_time nulls first, e.rank, e.id)
    from (
      select ev.*, case ev.kind when 'trip' then 0 when 'booking' then 1 else 2 end as rank
      from events ev
      order by ev.start_day, ev.start_time nulls first
      limit 2000
    ) e
  ), '[]'::jsonb);
end;
$$;

-- Deleting an account deletes its calendar link.
create or replace function public.handle_profile_deleted_calendar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.calendar_tokens where user_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_deleted_calendar on public.profiles;
create trigger profiles_deleted_calendar after update of deleted_at on public.profiles
  for each row execute function public.handle_profile_deleted_calendar();

revoke execute on function public.new_calendar_token() from public, anon, authenticated;
revoke execute on function public.my_calendar_link() from public, anon;
revoke execute on function public.reset_calendar_link() from public, anon;
revoke execute on function public.calendar_feed(text, uuid) from public;
revoke execute on function public.handle_profile_deleted_calendar() from public, anon, authenticated;
grant execute on function public.my_calendar_link() to authenticated;
grant execute on function public.reset_calendar_link() to authenticated;
-- Signed out on purpose: calendar apps fetch it with the token and nothing else.
grant execute on function public.calendar_feed(text, uuid) to anon, authenticated;
