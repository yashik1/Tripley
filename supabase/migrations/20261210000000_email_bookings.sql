-- Forward booking emails: each person gets a private address for each trip
-- (the inbound address with "+<token>", e.g. abc123+<token>@inbound.postmarkapp.com).
-- A confirmation forwarded there is read by the AI (the same monthly
-- allowance as receipts and screenshots) and saved as a private booking for
-- that person, with its PDF ticket, and they get a notification to check it
-- and share it with the group. The email-booking function does the reading;
-- this migration is what it may do in the database.
--
-- * trip_bookings.source: 'app', or 'email' for bookings made from an email.
--   Set by the database only (the app's column grants don't include it).
-- * trip_inboxes: one random token per person per trip (24 hex characters,
--   about 96 random bits, so the address stays within email's 64-character
--   limit). Read only through my_trip_inbox(); replaced by
--   reset_trip_inbox(); removed when they leave the trip or delete their
--   account.
-- * inbox_events: one row per email received, for the daily limit and to
--   ignore a repeat delivery of the same email. No content, kept 30 days.
-- * email_inbox_claim(token, message id, daily limit): the function's first
--   step: whose address it is, still on the trip, trip not over, under the
--   daily limit, not seen before.
-- * reserve_ai_scan(): also accepts '<trip>/email-<uuid>' as what a read is for.
-- * save_email_booking(): the private booking, its PDF as a private document,
--   and a notification. email_booking_failed(): a notification saying why
--   nothing was added.
--
-- Forward-only and additive.

-- ---------------------------------------------------------------------------
-- 1. Where a booking came from
-- ---------------------------------------------------------------------------
alter table public.trip_bookings add column if not exists source text not null default 'app';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'trip_bookings_source_check') then
    alter table public.trip_bookings add constraint trip_bookings_source_check check (source in ('app', 'email'));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Addresses and what arrived
-- ---------------------------------------------------------------------------
create table if not exists public.trip_inboxes (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{24}$'),
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
alter table public.trip_inboxes enable row level security;
revoke all on public.trip_inboxes from public, anon, authenticated;

create table if not exists public.inbox_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  trip_id uuid references public.trips (id) on delete set null,
  message_id text not null check (char_length(message_id) between 1 and 200),
  received_at timestamptz not null default now(),
  unique (user_id, message_id)
);
create index if not exists inbox_events_user_idx on public.inbox_events (user_id, received_at);
alter table public.inbox_events enable row level security;
revoke all on public.inbox_events from public, anon, authenticated;

create or replace function public.new_inbox_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select left(md5(gen_random_uuid()::text || clock_timestamp()::text), 24)
$$;

-- The caller's address token for a trip they're on, made on first use.
create or replace function public.my_trip_inbox(p_trip uuid)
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
  if not public.is_member_of(p_trip, v_uid) then
    raise exception 'Only people on the trip can do that.' using errcode = '42501';
  end if;
  select i.token into v_token from public.trip_inboxes i where i.trip_id = p_trip and i.user_id = v_uid;
  if v_token is null then
    insert into public.trip_inboxes (trip_id, user_id, token) values (p_trip, v_uid, public.new_inbox_token())
    on conflict (trip_id, user_id) do nothing;
    select i.token into v_token from public.trip_inboxes i where i.trip_id = p_trip and i.user_id = v_uid;
  end if;
  return v_token;
end;
$$;

-- A new address: the old one stops working.
create or replace function public.reset_trip_inbox(p_trip uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := public.new_inbox_token();
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not public.is_member_of(p_trip, v_uid) then
    raise exception 'Only people on the trip can do that.' using errcode = '42501';
  end if;
  insert into public.trip_inboxes (trip_id, user_id, token) values (p_trip, v_uid, v_token)
  on conflict (trip_id, user_id) do update set token = excluded.token, created_at = now();
  return v_token;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. An email arrives (the email-booking function, as service_role)
-- ---------------------------------------------------------------------------
-- status: 'ok' (with trip_id, user_id and the trip's place and dates for the
-- AI), 'unknown' (no such address, or they've left the trip), 'duplicate'
-- (this email was already handled), 'trip_closed', or 'too_many' (with
-- first: true for the first email over the limit today, so only that one is
-- answered with a notification).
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
  if p_token is null or p_token !~ '^[0-9a-f]{24}$' then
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

-- ---------------------------------------------------------------------------
-- 4. The same monthly allowance: '<trip>/email-<uuid>' is a valid read
--    (copied from 20261205000000_ai_free_for_all.sql; only the path check changes)
-- ---------------------------------------------------------------------------
create or replace function public.reserve_ai_scan(
  p_user uuid,
  p_request uuid,
  p_trip uuid,
  p_path text,
  p_limit int,
  p_per_minute int default 6
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc public.accounts%rowtype;
  v_req public.ai_scan_requests%rowtype;
  v_period text := public.ai_scan_period();
  v_used int;
  v_recent int;
  v_refunds int;
  v_pro boolean;
  v_switch_found boolean;
  v_on boolean;
  v_min_plan text;
  v_limit int;
begin
  if p_user is null or p_request is null or p_trip is null or coalesce(p_limit, -1) < 0 then
    return jsonb_build_object('status', 'bad_request');
  end if;
  if p_path is null or p_path !~ ('^' || p_trip::text || '/([A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp|pdf)|ai-plan-[0-9a-f-]{36}|email-[0-9a-f-]{36})$') then
    return jsonb_build_object('status', 'bad_request');
  end if;

  select * into v_acc from public.accounts where user_id = p_user for update;
  if not found then
    return jsonb_build_object('status', 'pro_required');
  end if;
  -- Pro from a subscription, or a bonus month from inviting friends.
  v_pro := (v_acc.plan = 'pro' and (v_acc.plan_expires_at is null or v_acc.plan_expires_at > now()))
    or coalesce(v_acc.bonus_pro_until > now(), false);
  select f.enabled, f.minimum_plan into v_on, v_min_plan
    from public.trip_feature_catalog f where f.feature_key = 'ai_helpers';
  v_switch_found := found;
  if v_switch_found and not v_on then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if v_pro then
    v_limit := p_limit;
  elsif v_switch_found and v_min_plan = 'free' then
    v_limit := least(p_limit, public.ai_free_monthly_limit());
  else
    return jsonb_build_object('status', 'pro_required');
  end if;
  if not public.is_member_of(p_trip, p_user) then
    return jsonb_build_object('status', 'not_member');
  end if;

  v_used := case when v_acc.ai_scans_period = v_period then v_acc.ai_scans_used else 0 end;

  -- Reservations whose function died without finishing are refunded.
  with stale as (
    update public.ai_scan_requests r set status = 'released', finished_at = now()
    where r.user_id = p_user and r.status = 'reserved' and r.created_at < now() - interval '10 minutes'
    returning r.period
  )
  select count(*) filter (where period = v_period) into v_refunds from stale;
  v_used := greatest(0, v_used - v_refunds);
  -- Read receipts are only kept for a day; old request rows for 90 days.
  update public.ai_scan_requests set result = null
    where user_id = p_user and result is not null and finished_at < now() - interval '1 day';
  delete from public.ai_scan_requests where user_id = p_user and created_at < now() - interval '90 days';

  select * into v_req from public.ai_scan_requests where id = p_request;
  if found then
    if v_req.user_id <> p_user or v_req.trip_id <> p_trip or v_req.path <> p_path then
      return jsonb_build_object('status', 'bad_request');
    end if;
    if v_req.status = 'done' and v_req.result is not null then
      -- A retry of a read that already worked: same answer, no extra charge.
      update public.accounts set ai_scans_used = v_used, ai_scans_period = v_period where user_id = p_user;
      return jsonb_build_object('status', 'done', 'result', v_req.result, 'scans_left', greatest(0, v_limit - v_used));
    end if;
    if v_req.status = 'reserved' then
      update public.accounts set ai_scans_used = v_used, ai_scans_period = v_period where user_id = p_user;
      return jsonb_build_object('status', 'in_progress');
    end if;
  end if;

  if v_used >= v_limit then
    update public.accounts set ai_scans_used = v_used, ai_scans_period = v_period where user_id = p_user;
    return jsonb_build_object('status', 'quota_exceeded', 'limit', v_limit);
  end if;
  select count(*) into v_recent from public.ai_scan_requests
    where user_id = p_user and created_at > now() - interval '1 minute';
  if v_recent >= greatest(coalesce(p_per_minute, 6), 1) then
    update public.accounts set ai_scans_used = v_used, ai_scans_period = v_period where user_id = p_user;
    return jsonb_build_object('status', 'rate_limited');
  end if;

  update public.accounts
    set ai_scans_used = v_used + 1, ai_scans_period = v_period, updated_at = now()
    where user_id = p_user;
  insert into public.ai_scan_requests (id, user_id, trip_id, path, period, status, scans_left, created_at)
  values (p_request, p_user, p_trip, p_path, v_period, 'reserved', v_limit - v_used - 1, now())
  on conflict (id) do update
    set status = 'reserved', period = excluded.period, result = null, scans_left = excluded.scans_left,
        error_code = null, error_message = null, created_at = now(), finished_at = null;
  return jsonb_build_object('status', 'reserved', 'scans_left', v_limit - v_used - 1);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Saving what was read (the email-booking function, as service_role)
-- ---------------------------------------------------------------------------
-- p_booking: kind, title, provider, reference, start_day, start_time,
-- end_day, end_time, from_place, to_place, address, notes, already checked
-- and trimmed by the function (the table's own checks still apply). The PDF,
-- if any, was uploaded to trip-docs at p_doc_path by the function; it becomes
-- the booking's private document, owned by the person. If the document can't
-- be added (say the trip has 300 already) the booking is still saved.
-- Returns { booking_id, document }.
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
    from_place, to_place, address, notes, private, source, created_by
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
    true, 'email', p_user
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
    'Added from your email: "' || v_title || '". Only you can see it. Check it, then share it with the group.',
    jsonb_build_object('trip_id', p_trip, 'booking_id', v_id)
  );
  return jsonb_build_object('booking_id', v_id, 'document', v_doc);
end;
$$;

-- Nothing was added: tell them why (the function words it).
create or replace function public.email_booking_failed(p_user uuid, p_trip uuid, p_body text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if p_user is null or p_trip is null or not public.is_member_of(p_trip, p_user) then
    return false;
  end if;
  select name into v_name from public.trips where id = p_trip;
  insert into public.notifications (user_id, trip_id, kind, title, body, data)
  values (
    p_user, p_trip, 'booking_email_failed', v_name,
    left(coalesce(nullif(btrim(p_body), ''), 'Your forwarded email couldn''t be read. Add the booking in the app instead.'), 300),
    jsonb_build_object('trip_id', p_trip)
  );
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Leaving a trip, or deleting your account, removes your addresses
-- ---------------------------------------------------------------------------
create or replace function public.handle_member_left_inbox()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.trip_inboxes where trip_id = old.trip_id and user_id = old.user_id;
  return old;
end;
$$;
drop trigger if exists trip_members_left_inbox on public.trip_members;
create trigger trip_members_left_inbox after delete on public.trip_members
  for each row execute function public.handle_member_left_inbox();

create or replace function public.handle_profile_deleted_inbox()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.trip_inboxes where user_id = new.id;
    delete from public.inbox_events where user_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_deleted_inbox on public.profiles;
create trigger profiles_deleted_inbox after update of deleted_at on public.profiles
  for each row execute function public.handle_profile_deleted_inbox();

-- ---------------------------------------------------------------------------
-- 7. Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.new_inbox_token() from public, anon, authenticated;
revoke execute on function public.my_trip_inbox(uuid) from public, anon;
revoke execute on function public.reset_trip_inbox(uuid) from public, anon;
revoke execute on function public.email_inbox_claim(text, text, int) from public, anon, authenticated;
revoke execute on function public.save_email_booking(uuid, uuid, jsonb, text, text, int) from public, anon, authenticated;
revoke execute on function public.email_booking_failed(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_member_left_inbox() from public, anon, authenticated;
revoke execute on function public.handle_profile_deleted_inbox() from public, anon, authenticated;
grant execute on function public.my_trip_inbox(uuid) to authenticated;
grant execute on function public.reset_trip_inbox(uuid) to authenticated;
grant execute on function public.email_inbox_claim(text, text, int) to service_role;
grant execute on function public.save_email_booking(uuid, uuid, jsonb, text, text, int) to service_role;
grant execute on function public.email_booking_failed(uuid, uuid, text) to service_role;
