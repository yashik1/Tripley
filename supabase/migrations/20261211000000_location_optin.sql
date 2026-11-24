-- Location sharing is opt-in, for as long as you choose.
--
-- * New members (and the organizer of a new trip) start with sharing OFF; they
--   turn it on from the trip's map for 1 hour, until tonight, or the whole
--   trip. Existing members keep what they have.
-- * trip_members.sharing_until: when it stops by itself (null = when the trip
--   ends). Must be in the future when set; cleared when sharing is turned off.
-- * Once it has passed, uploads are refused and others no longer see the
--   position; a job (every 5 minutes) turns sharing off, deletes the position
--   and tells the person it stopped.
-- * Positions are stored rounded to 4 decimal places (about 11 m).
--
-- Forward-only and additive.

alter table public.trip_members alter column location_sharing set default false;
alter table public.trip_members add column if not exists sharing_until timestamptz;
grant update (sharing_until) on public.trip_members to authenticated;

-- Sharing on needs an end in the future (or none); sharing off has no end.
create or replace function public.guard_sharing_until()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.location_sharing then
    new.sharing_until := null;
  elsif new.sharing_until is not null
        and new.sharing_until is distinct from old.sharing_until
        and new.sharing_until <= now() then
    raise exception 'Choose a time in the future.' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trip_members_sharing_until on public.trip_members;
create trigger trip_members_sharing_until before update of location_sharing, sharing_until on public.trip_members
  for each row execute function public.guard_sharing_until();

-- You may send your position only while sharing is on and hasn't run out.
create or replace function public.can_share_location(p_trip uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.trip_is_active(p_trip) and exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid() and m.location_sharing
      and (m.sharing_until is null or m.sharing_until > now())
  )
$$;

-- Others see a position only while its owner is still sharing.
drop policy if exists "locations: members can read" on public.member_locations;
create policy "locations: members can read"
  on public.member_locations for select to authenticated
  using (
    public.is_trip_member(trip_id) and public.trip_is_active(trip_id)
    and exists (
      select 1 from public.trip_members m
      where m.trip_id = member_locations.trip_id and m.user_id = member_locations.user_id
        and m.location_sharing and (m.sharing_until is null or m.sharing_until > now())
    )
  );

-- About 11 m is plenty to find each other; nothing finer is kept.
create or replace function public.round_member_location()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.lat := round(new.lat::numeric, 4)::double precision;
  new.lng := round(new.lng::numeric, 4)::double precision;
  return new;
end;
$$;
drop trigger if exists member_locations_round on public.member_locations;
create trigger member_locations_round before insert or update of lat, lng on public.member_locations
  for each row execute function public.round_member_location();
update public.member_locations
  set lat = round(lat::numeric, 4)::double precision, lng = round(lng::numeric, 4)::double precision
  where lat <> round(lat::numeric, 4)::double precision or lng <> round(lng::numeric, 4)::double precision;

-- Sharing whose time is up: turn it off (the pause trigger deletes the
-- position) and tell the person. Returns how many stopped.
create or replace function public.expire_location_sharing()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with stopped as (
    update public.trip_members m
      set location_sharing = false
      where m.location_sharing and m.sharing_until is not null and m.sharing_until <= now()
      returning m.trip_id, m.user_id
  ), told as (
    insert into public.notifications (user_id, trip_id, kind, title, body, data)
    select s.user_id, s.trip_id, 'sharing_stopped', t.name,
           'Your location sharing stopped, as you chose. Turn it on again from the map.',
           jsonb_build_object('trip_id', s.trip_id)
    from stopped s join public.trips t on t.id = s.trip_id
    returning 1
  )
  select count(*) into v_count from told;
  return v_count;
end;
$$;

revoke execute on function public.guard_sharing_until() from public, anon, authenticated;
revoke execute on function public.round_member_location() from public, anon, authenticated;
revoke execute on function public.expire_location_sharing() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'tripley-sharing-expiry') then
      perform cron.unschedule('tripley-sharing-expiry');
    end if;
    perform cron.schedule('tripley-sharing-expiry', '*/5 * * * *', 'select public.expire_location_sharing()');
  end if;
end;
$$;
