-- Bookings read from a forwarded email are drafts until their owner checks
-- them: the brief asks for a review step before AI-read details count.
--
-- * trip_bookings.needs_review: true for bookings made from an email
--   (save_email_booking); the owner clears it by reviewing and saving.
-- * While true, the booking stays private (it can't be shared or put in the
--   plan) and isn't in the calendar feed. Only true -> false is allowed.
--
-- Forward-only and additive.

alter table public.trip_bookings add column if not exists needs_review boolean not null default false;
grant update (needs_review) on public.trip_bookings to authenticated;

create or replace function public.guard_booking_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.needs_review and not old.needs_review then
      raise exception 'A checked booking stays checked.' using errcode = '22023';
    end if;
  elsif new.needs_review and auth.uid() is not null then
    -- Only the email path (no signed-in caller) makes drafts.
    new.needs_review := false;
  end if;
  if new.needs_review and not new.private then
    raise exception 'Check the booking before you share it.' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trip_bookings_review on public.trip_bookings;
create trigger trip_bookings_review before insert or update of needs_review, private on public.trip_bookings
  for each row execute function public.guard_booking_review();
revoke execute on function public.guard_booking_review() from public, anon, authenticated;

-- The calendar leaves drafts out (copied from 20261209000000_calendar_feed.sql; one line changes).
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
      where b.start_day is not null and (not b.private or b.created_by = v_uid) and not b.needs_review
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

-- Bookings from email start as drafts (copied from 20261210000000_email_bookings.sql).
create or replace function public.save_email_booking(
  p_user uuid,
  p_trip uuid,
  p_booking jsonb,
  p_doc_path text default null,
  p_doc_name text default null,
  p_doc_bytes int default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips%rowtype;
  v_id uuid;
  v_title text;
  v_doc boolean := false;
  v_kind text := coalesce(p_booking ->> 'kind', 'other');
begin
  if p_user is null or p_trip is null or p_booking is null or jsonb_typeof(p_booking) <> 'object' then
    raise exception 'Nothing to save.' using errcode = '22023';
  end if;
  if not public.is_member_of(p_trip, p_user) or not public.trip_is_active(p_trip) then
    raise exception 'Only people on the trip can do that.' using errcode = '42501';
  end if;
  select * into v_trip from public.trips where id = p_trip;
  if v_kind not in ('flight', 'train', 'bus', 'ferry', 'car', 'stay', 'ticket', 'other') then
    v_kind := 'other';
  end if;
  v_title := left(coalesce(nullif(btrim(p_booking ->> 'title'), ''), 'Booking from email'), 120);

  insert into public.trip_bookings (
    trip_id, kind, title, provider, reference, start_day, start_time, end_day, end_time,
    from_place, to_place, address, notes, private, source, needs_review, created_by
  ) values (
    p_trip, v_kind, v_title,
    left(nullif(btrim(p_booking ->> 'provider'), ''), 80),
    left(nullif(btrim(p_booking ->> 'reference'), ''), 60),
    nullif(p_booking ->> 'start_day', '')::date,
    nullif(p_booking ->> 'start_time', '')::time,
    nullif(p_booking ->> 'end_day', '')::date,
    nullif(p_booking ->> 'end_time', '')::time,
    left(nullif(btrim(p_booking ->> 'from_place'), ''), 120),
    left(nullif(btrim(p_booking ->> 'to_place'), ''), 120),
    left(nullif(btrim(p_booking ->> 'address'), ''), 300),
    left(nullif(btrim(p_booking ->> 'notes'), ''), 1000),
    true, 'email', true, p_user
  )
  returning id into v_id;

  if p_doc_path is not null then
    if p_doc_path !~ ('^' || p_trip::text || '/email-[0-9a-f-]{36}\.pdf$') then
      raise exception 'That file isn''t from an email.' using errcode = '22023';
    end if;
    begin
      update storage.objects set owner = p_user
        where bucket_id = 'trip-docs' and name = p_doc_path and owner is null;
      if found then
        -- The document rules check the file is the uploader's own
        -- (storage.objects.owner = auth.uid()), so for this one insert the
        -- database acts as the person. Only for this transaction, and reset after.
        perform set_config('request.jwt.claim.sub', p_user::text, true);
        insert into public.trip_documents (trip_id, booking_id, name, path, mime, size_bytes, private, uploaded_by)
        values (p_trip, v_id, left(coalesce(nullif(btrim(p_doc_name), ''), 'Booking.pdf'), 120), p_doc_path, 'application/pdf', greatest(coalesce(p_doc_bytes, 1), 1), true, p_user);
        perform set_config('request.jwt.claim.sub', '', true);
        v_doc := true;
      end if;
    exception when others then
      v_doc := false;
    end;
  end if;

  insert into public.notifications (user_id, trip_id, kind, title, body, data)
  values (
    p_user, p_trip, 'booking_from_email', v_trip.name,
    'Read from your email: "' || v_title || '". Check the details and save it; then you can share it with the group.',
    jsonb_build_object('trip_id', p_trip, 'booking_id', v_id)
  );
  return jsonb_build_object('booking_id', v_id, 'document', v_doc);
end;
$$;
