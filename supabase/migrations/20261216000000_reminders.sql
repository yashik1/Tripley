-- Reminders, sent by the database at the right local time for the trip.
--
-- * trips.timezone: the trip's IANA time zone (from the destination's map
--   point, or the organizer's phone; changeable in trip settings). Trips
--   without one get no time-of-day reminders until it is set (the app sets
--   it when the organizer next opens the trip).
-- * trip_bookings.cancel_by: the last day to cancel for free.
-- * send_due_reminders(), every 15 minutes (cron "tripley-reminders"):
--     - the evening before (from 19:00): tomorrow's plan, to everyone;
--     - 1 hour before a plan stop, to everyone except who said "Not going";
--     - 3 hours before a flight, train, bus or ferry, and the morning of a
--       stay's check-in (from 08:00), to the people it's for;
--     - 2 days before the free cancellation ends, to whoever added the booking;
--     - 30 days before a document expires, to whoever added it.
--   Only people still on the trip who can see the item, with the "Reminders"
--   setting on (on unless turned off), on trips that haven't ended. Private
--   bookings remind only their owner; bookings read from an email remind no
--   one until they're checked. Each reminder is sent once (reminder_log),
--   even if the job runs late or twice; one that's more than its window late
--   is skipped rather than sent at 3 a.m.
--
-- Forward-only and additive.

alter table public.trips add column if not exists timezone text
  check (timezone is null or (char_length(timezone) <= 64 and timezone ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}$'));
grant insert (timezone) on public.trips to authenticated;
grant update (timezone) on public.trips to authenticated;

-- Only real time zones (the database's own list).
create or replace function public.guard_trip_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.timezone is not null and (tg_op = 'INSERT' or new.timezone is distinct from old.timezone)
     and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trips_timezone_guard on public.trips;
create trigger trips_timezone_guard before insert or update of timezone on public.trips
  for each row execute function public.guard_trip_timezone();
revoke execute on function public.guard_trip_timezone() from public, anon, authenticated;

alter table public.trip_bookings add column if not exists cancel_by date
  check (cancel_by is null or cancel_by between date '2000-01-01' and date '2100-12-31');
grant insert (cancel_by) on public.trip_bookings to authenticated;
grant update (cancel_by) on public.trip_bookings to authenticated;

-- Which reminders went out. Nobody reads or writes it but the job.
create table if not exists public.reminder_log (
  key text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  sent_at timestamptz not null default now()
);
create index if not exists reminder_log_sent_idx on public.reminder_log (sent_at);
alter table public.reminder_log enable row level security;
revoke all on public.reminder_log from public, anon, authenticated;

-- "10:00" from a time.
create or replace function public.hhmm(p time)
returns text
language sql
stable
set search_path = ''
as $$ select to_char(p, 'HH24:MI') $$;
revoke execute on function public.hhmm(time) from public, anon, authenticated;

create or replace function public.send_due_reminders(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_sent int := 0;
begin
  for r in
    with trip as (
      select t.id, t.name, t.ends_on, (p_now at time zone t.timezone) as local_now
      from public.trips t
      where t.timezone is not null
        and t.ended_at is null
        and (t.ends_on is null or t.ends_on >= (p_now at time zone t.timezone)::date - 1)
    ),
    member as (
      select m.trip_id, m.user_id
      from public.trip_members m
      where public.wants_notification(m.user_id, 'reminders', true)
    ),
    -- Bookings someone can be reminded of, and whom.
    booking_people as (
      select b.*, t.name as trip_name, t.local_now, m.user_id
      from public.trip_bookings b
      join trip t on t.id = b.trip_id
      join member m on m.trip_id = b.trip_id
      where not b.needs_review
        and case
          when b.private then m.user_id = b.created_by
          when cardinality(b.traveller_ids) > 0 then m.user_id = any (b.traveller_ids)
          else true
        end
    ),
    due as (
      -- The evening before: tomorrow's plan.
      select m.user_id, t.id as trip_id, 'reminder_plan'::text as kind,
        'digest:' || t.id || ':' || ((t.local_now)::date + 1) || ':' || m.user_id as key,
        t.name as title,
        'Tomorrow: ' || (
          select string_agg(coalesce(public.hhmm(i.starts_at) || ' ', '') || i.title, ', ' order by i.starts_at nulls last, i.position)
          from (select * from public.itinerary_items i2 where i2.trip_id = t.id and i2.day = (t.local_now)::date + 1
                order by i2.starts_at nulls last, i2.position limit 3) i
        ) || case when (select count(*) from public.itinerary_items i3 where i3.trip_id = t.id and i3.day = (t.local_now)::date + 1) > 3
                  then ' and ' || ((select count(*) from public.itinerary_items i3 where i3.trip_id = t.id and i3.day = (t.local_now)::date + 1) - 3) || ' more'
                  else '' end as body,
        jsonb_build_object('trip_id', t.id, 'day', (t.local_now)::date + 1) as data
      from trip t
      join member m on m.trip_id = t.id
      where (t.local_now)::time >= time '19:00' and (t.local_now)::time < time '23:00'
        and exists (select 1 from public.itinerary_items i where i.trip_id = t.id and i.day = (t.local_now)::date + 1)

      union all
      -- An hour before a plan stop.
      select m.user_id, t.id, 'reminder_stop',
        'stop:' || i.id || ':' || i.day || 'T' || i.starts_at || ':' || m.user_id,
        t.name,
        'At ' || public.hhmm(i.starts_at) || ': ' || i.title || coalesce(' · ' || coalesce(i.place_name, i.address), ''),
        jsonb_build_object('trip_id', t.id, 'item_id', i.id)
      from public.itinerary_items i
      join trip t on t.id = i.trip_id
      join member m on m.trip_id = i.trip_id
      where i.starts_at is not null
        and (i.day + i.starts_at) > t.local_now
        and (i.day + i.starts_at) <= t.local_now + interval '60 minutes'
        and not exists (select 1 from public.itinerary_rsvps v where v.item_id = i.id and v.user_id = m.user_id and v.status = 'not_going')

      union all
      -- Three hours before a journey.
      select b.user_id, b.trip_id, 'reminder_booking',
        'travel:' || b.id || ':' || b.start_day || 'T' || b.start_time || ':' || b.user_id,
        b.trip_name,
        initcap(b.kind) || ' at ' || public.hhmm(b.start_time) || ': ' || b.title || coalesce(' · ref ' || b.reference, ''),
        jsonb_build_object('trip_id', b.trip_id, 'booking_id', b.id)
      from booking_people b
      where b.kind in ('flight', 'train', 'bus', 'ferry')
        and b.start_time is not null
        and (b.start_day + b.start_time) > b.local_now
        and (b.start_day + b.start_time) <= b.local_now + interval '3 hours'

      union all
      -- The morning of a check-in.
      select b.user_id, b.trip_id, 'reminder_booking',
        'checkin:' || b.id || ':' || b.start_day || ':' || b.user_id,
        b.trip_name,
        'Check-in today: ' || b.title || coalesce(' from ' || public.hhmm(b.start_time), '') || coalesce(' · ref ' || b.reference, ''),
        jsonb_build_object('trip_id', b.trip_id, 'booking_id', b.id)
      from booking_people b
      where b.kind = 'stay'
        and b.start_day = (b.local_now)::date
        and (b.local_now)::time >= time '08:00' and (b.local_now)::time < time '22:00'

      union all
      -- Free cancellation ends in two days (or less, for one added late).
      select b.user_id, b.trip_id, 'reminder_booking',
        'cancel:' || b.id || ':' || b.cancel_by,
        b.trip_name,
        'Free cancellation for ' || b.title || ' ends ' ||
          case when b.cancel_by = (b.local_now)::date then 'today' else to_char(b.cancel_by, 'FMDD Mon') end || '.',
        jsonb_build_object('trip_id', b.trip_id, 'booking_id', b.id)
      from booking_people b
      where b.cancel_by is not null
        and b.user_id = b.created_by
        and b.cancel_by between (b.local_now)::date and (b.local_now)::date + 2
        and (b.local_now)::time >= time '09:00' and (b.local_now)::time < time '22:00'

      union all
      -- A document runs out within 30 days.
      select d.uploaded_by, d.trip_id, 'reminder_document',
        'docexp:' || d.id || ':' || d.expires_on,
        t.name,
        d.name || case when d.expires_on < (t.local_now)::date + 1 then ' expires today.'
                       else ' expires on ' || to_char(d.expires_on, 'FMDD Mon YYYY') end
          || case when t.ends_on is not null and d.expires_on < t.ends_on then ', before the trip ends.' else '.' end,
        jsonb_build_object('trip_id', d.trip_id, 'document_id', d.id)
      from public.trip_documents d
      join trip t on t.id = d.trip_id
      join member m on m.trip_id = d.trip_id and m.user_id = d.uploaded_by
      where d.expires_on is not null
        and d.expires_on between (t.local_now)::date and (t.local_now)::date + 30
        and (t.local_now)::time >= time '09:00' and (t.local_now)::time < time '22:00'
    )
    select * from due where body is not null
  loop
    insert into public.reminder_log (key, user_id) values (r.key, r.user_id) on conflict (key) do nothing;
    if found then
      perform public.notify(r.user_id, r.trip_id, r.kind, r.title, left(r.body, 300), r.data);
      v_sent := v_sent + 1;
    end if;
  end loop;

  delete from public.reminder_log where sent_at < p_now - interval '90 days';
  return v_sent;
end;
$$;
revoke execute on function public.send_due_reminders(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'tripley-reminders') then
      perform cron.unschedule('tripley-reminders');
    end if;
    perform cron.schedule('tripley-reminders', '*/15 * * * *', 'select public.send_due_reminders()');
  end if;
end;
$$;
