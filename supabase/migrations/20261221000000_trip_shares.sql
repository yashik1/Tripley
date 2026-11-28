-- Public links to share a trip on social media ("Share trip").
--
-- * trip_shares: a link anyone on the trip can make, at /s/<code> on the
--   website. Each link holds what its maker chose to show: the trip's
--   basics always (name, destination, the credited destination photo, how
--   many days and stops), the dates if ticked, the day-by-day plan if
--   ticked, and up to 12 photos the maker added themselves.
-- * Never shown, whatever is ticked: money, bookings, documents, anyone's
--   location, safety cards, other people's names or photos, and stops that
--   are stays, transport, notes or free time, or that come from a booking.
-- * You see your own links; organizers see every link on their trip and can
--   turn any off. Leaving the trip (or deleting your account) removes your
--   links; deleting the trip removes them all.
-- * shared_trip(code) is what the public page shows. Only the service role
--   (the shared-trip function) can call it; it adds short-lived signed links
--   for the chosen photos, which stay in the private bucket.
--
-- Forward-only and additive.

create table if not exists public.trip_shares (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  created_by uuid not null default auth.uid(),
  code text not null unique check (code ~ '^[0-9a-f]{16}$'),
  show_dates boolean not null default false,
  show_plan boolean not null default false,
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 12),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (trip_id, created_by) references public.trip_members (trip_id, user_id) on delete cascade
);
create index if not exists trip_shares_trip_idx on public.trip_shares (trip_id, created_at desc);
create index if not exists trip_shares_maker_idx on public.trip_shares (created_by, created_at desc);

alter table public.trip_shares enable row level security;
drop policy if exists "trip shares: yours, or all on a trip you organize" on public.trip_shares;
create policy "trip shares: yours, or all on a trip you organize" on public.trip_shares for select to authenticated
  using (created_by = auth.uid() or public.is_trip_organizer(trip_id));
revoke all on public.trip_shares from public, anon, authenticated;
grant select on public.trip_shares to authenticated;

-- 16 hex characters (64 random bits) from a random UUID.
create or replace function public.new_share_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select left(md5(gen_random_uuid()::text || clock_timestamp()::text), 16)
$$;
revoke execute on function public.new_share_code() from public, anon, authenticated;

-- Make a public link. Photos must be on this trip and added by you.
create or replace function public.create_trip_share(p_trip uuid, p_show_dates boolean, p_show_plan boolean, p_photos text[] default '{}')
returns public.trip_shares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  -- Without repeats, in the order chosen (the first one goes on the card).
  v_photos text[] := coalesce((
    select array_agg(p order by o)
    from (select p, min(o) as o from unnest(coalesce(p_photos, '{}')) with ordinality as u (p, o) where p is not null group by p) x
  ), '{}');
  v_bad text;
  v_row public.trip_shares%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not public.is_trip_member(p_trip) then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  if cardinality(v_photos) > 12 then
    raise exception 'Choose up to 12 photos.' using errcode = '22023';
  end if;
  select p into v_bad
  from unnest(v_photos) p
  where not exists (
      select 1 from public.post_photos pp join public.trip_posts tp on tp.id = pp.post_id
      where pp.trip_id = p_trip and pp.path = p and tp.author_id = v_uid
    )
    and not exists (select 1 from public.trip_memories m where m.trip_id = p_trip and p = any (m.photo_paths) and m.created_by = v_uid)
    and not exists (select 1 from public.trip_places pl where pl.trip_id = p_trip and pl.photo_path = p and pl.created_by = v_uid)
  limit 1;
  if found then
    raise exception 'You can share only photos you added to this trip.' using errcode = '42501';
  end if;
  if (select count(*) from public.trip_shares s where s.created_by = v_uid and s.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You’ve made a lot of links today. Try again tomorrow.' using errcode = '54000';
  end if;
  insert into public.trip_shares (trip_id, created_by, code, show_dates, show_plan, photo_paths)
  values (p_trip, v_uid, public.new_share_code(), coalesce(p_show_dates, false), coalesce(p_show_plan, false), v_photos)
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.create_trip_share(uuid, boolean, boolean, text[]) from public, anon;
grant execute on function public.create_trip_share(uuid, boolean, boolean, text[]) to authenticated;

-- Turn a link off: whoever made it, or an organizer of the trip.
create or replace function public.revoke_trip_share(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.trip_shares%rowtype;
begin
  select * into v_row from public.trip_shares where id = p_id;
  if not found or not (v_row.created_by = auth.uid() or public.is_trip_organizer(v_row.trip_id)) then
    raise exception 'Link not found.' using errcode = 'P0002';
  end if;
  update public.trip_shares set revoked_at = coalesce(revoked_at, now()) where id = p_id;
end;
$$;
revoke execute on function public.revoke_trip_share(uuid) from public, anon;
grant execute on function public.revoke_trip_share(uuid) to authenticated;

-- What the public page at /s/<code> shows; null for an unknown or turned-off link.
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
  if p_code is null or p_code !~ '^[0-9a-f]{16}$' then
    return null;
  end if;
  select * into v_share from public.trip_shares where code = p_code and revoked_at is null;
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
