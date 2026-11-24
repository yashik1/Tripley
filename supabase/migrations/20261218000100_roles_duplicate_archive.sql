-- Co-organizers, handing a trip over, duplicating a trip, and a personal
-- archive.
--
-- * Co-organizers can do what the organizer does day to day: edit the trip,
--   tidy anyone's plan stops, ideas, polls and posts, set the dates, change
--   the invite link, remove members. Every use of is_trip_organizer() was
--   checked for this. Only the owner (trips.organizer_id) can delete the
--   trip, hand it over, make or unmake co-organizers, or remove one.
--   Co-organizers can leave like anyone else; the owner hands over first.
-- * set_member_role(): the owner makes someone a co-organizer, or back.
-- * transfer_trip(): the owner hands the trip to another member and stays on
--   as a co-organizer.
-- * duplicate_trip(): anyone on a trip can start a new trip of their own from
--   it: the plan (moved to the new dates), ideas, group tasks and your own
--   packing list, with the destination, currency, theme, time zone and
--   budget. Not copied: people, bills, payments, bookings, documents,
--   photos, posts or votes.
-- * trip_members.archived_at: hide a trip from your list (just for you).
--
-- Forward-only and additive. The co_organizer role was added in
-- 20261218000000_co_organizer_enum.sql.

create or replace function public.is_trip_organizer(p_trip uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid() and m.role in ('organizer', 'co_organizer')
  )
$$;

create or replace function public.is_trip_owner(p_trip uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.trips t where t.id = p_trip and t.organizer_id = auth.uid())
$$;
revoke execute on function public.is_trip_owner(uuid) from public, anon;
grant execute on function public.is_trip_owner(uuid) to authenticated;

-- Only the owner deletes the trip.
drop policy if exists "trips: organizer can delete" on public.trips;
create policy "trips: organizer can delete"
  on public.trips for delete to authenticated
  using (organizer_id = auth.uid());

-- Anyone but the owner can leave; organizers remove members; only the owner removes a co-organizer.
drop policy if exists "members: leave, or organizer removes a member" on public.trip_members;
create policy "members: leave, or organizer removes a member"
  on public.trip_members for delete to authenticated
  using (
    (user_id = auth.uid() and role <> 'organizer')
    or (role = 'member' and public.is_trip_organizer(trip_id))
    or (role = 'co_organizer' and public.is_trip_owner(trip_id))
  );

-- The owner makes someone a co-organizer, or a member again.
create or replace function public.set_member_role(p_trip uuid, p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips%rowtype;
  v_old public.member_role;
begin
  if p_role not in ('member', 'co_organizer') then
    raise exception 'A member can be made a co-organizer or a member.' using errcode = '22023';
  end if;
  select * into v_trip from public.trips where id = p_trip for update;
  if not found or not public.is_trip_member(p_trip) then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  if v_trip.organizer_id <> auth.uid() then
    raise exception 'Only the organizer can change who helps organize.' using errcode = '42501';
  end if;
  if p_user = v_trip.organizer_id then
    raise exception 'To hand over the trip, use "Hand over the trip".' using errcode = '22023';
  end if;
  select role into v_old from public.trip_members where trip_id = p_trip and user_id = p_user for update;
  if not found then
    raise exception 'They aren''t on this trip.' using errcode = 'P0002';
  end if;
  if v_old::text = p_role then
    return;
  end if;
  update public.trip_members set role = p_role::public.member_role where trip_id = p_trip and user_id = p_user;
  perform public.notify(
    p_user, p_trip, 'role_changed', v_trip.name,
    case when p_role = 'co_organizer' then 'You''re now a co-organizer of this trip.' else 'You''re no longer a co-organizer of this trip.' end,
    jsonb_build_object('trip_id', p_trip, 'role', p_role)
  );
end;
$$;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

-- The owner hands the trip to another member and stays on as a co-organizer.
create or replace function public.transfer_trip(p_trip uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips%rowtype;
begin
  select * into v_trip from public.trips where id = p_trip for update;
  if not found or not public.is_trip_member(p_trip) then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  if v_trip.organizer_id <> auth.uid() then
    raise exception 'Only the organizer can hand over the trip.' using errcode = '42501';
  end if;
  if p_to = auth.uid() then
    return;
  end if;
  if not exists (select 1 from public.trip_members where trip_id = p_trip and user_id = p_to) then
    raise exception 'They aren''t on this trip.' using errcode = 'P0002';
  end if;
  perform set_config('tripley.allow_organizer_change', 'on', true);
  update public.trip_members set role = 'co_organizer' where trip_id = p_trip and user_id = auth.uid();
  update public.trip_members set role = 'organizer' where trip_id = p_trip and user_id = p_to;
  update public.trips set organizer_id = p_to where id = p_trip;
  perform set_config('tripley.allow_organizer_change', 'off', true);
  perform public.notify(
    p_to, p_trip, 'organizer_changed', v_trip.name,
    public.display_name_of(auth.uid()) || ' handed the trip to you. You''re the organizer now.',
    jsonb_build_object('trip_id', p_trip)
  );
end;
$$;
revoke execute on function public.transfer_trip(uuid, uuid) from public, anon;
grant execute on function public.transfer_trip(uuid, uuid) to authenticated;

-- A new trip of your own from one you're on, starting on p_start.
create or replace function public.duplicate_trip(p_trip uuid, p_start date, p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_src public.trips%rowtype;
  v_new uuid;
  v_base date;
  v_shift int;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into v_src from public.trips where id = p_trip;
  if not found or not public.is_trip_member(p_trip) then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  if p_start is null or p_start < (now() at time zone 'utc')::date - 1 or p_start > (now() at time zone 'utc')::date + 3650 then
    raise exception 'Pick a start day from today on.' using errcode = '22023';
  end if;
  -- Days move with the start: the source's first day (or first stop) becomes p_start.
  v_base := coalesce(v_src.starts_on, (select min(i.day) from public.itinerary_items i where i.trip_id = p_trip), p_start);
  v_shift := p_start - v_base;

  insert into public.trips (
    name, base_currency, starts_on, ends_on, destination, destination_lat, destination_lng, organizer_id,
    theme, timezone, budget_minor, place_photo_url, place_photo_page, place_photo_credit, place_photo_for, place_photo_off
  )
  values (
    left(coalesce(nullif(btrim(p_name), ''), 'Copy of ' || v_src.name), 80),
    v_src.base_currency,
    p_start,
    case when v_src.starts_on is not null and v_src.ends_on is not null then p_start + (v_src.ends_on - v_src.starts_on) end,
    v_src.destination, v_src.destination_lat, v_src.destination_lng, auth.uid(),
    v_src.theme, v_src.timezone, v_src.budget_minor,
    v_src.place_photo_url, v_src.place_photo_page, v_src.place_photo_credit, v_src.place_photo_for, v_src.place_photo_off
  )
  returning id into v_new;

  insert into public.itinerary_items (trip_id, day, title, starts_at, ends_at, place_name, address, lat, lng, notes, kind, cost_minor, cost_currency, url)
  select v_new, i.day + v_shift, i.title, i.starts_at, i.ends_at, i.place_name, i.address, i.lat, i.lng, i.notes, i.kind, i.cost_minor, i.cost_currency, i.url
  from public.itinerary_items i
  where i.trip_id = p_trip
  order by i.day, i.position, i.created_at;

  insert into public.trip_suggestions (trip_id, category, name, description, address, lat, lng, cost_minor, cost_currency)
  select v_new, s.category, s.name, s.description, s.address, s.lat, s.lng, s.cost_minor, s.cost_currency
  from public.trip_suggestions s
  where s.trip_id = p_trip
  order by s.created_at;

  insert into public.trip_tasks (trip_id, kind, title)
  select v_new, t.kind, t.title
  from public.trip_tasks t
  where t.trip_id = p_trip and (t.kind = 'group' or t.created_by = auth.uid())
  order by t.created_at;

  return v_new;
end;
$$;
revoke execute on function public.duplicate_trip(uuid, date, text) from public, anon;
grant execute on function public.duplicate_trip(uuid, date, text) to authenticated;

-- Your own archive: the trip leaves your list (and comes back when you unarchive it).
alter table public.trip_members add column if not exists archived_at timestamptz;
grant update (archived_at) on public.trip_members to authenticated;
