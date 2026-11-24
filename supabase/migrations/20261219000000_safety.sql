-- The safety card and check-ins.
--
-- * trip_safety: your emergency contact, travel insurance (insurer, policy
--   number, assistance phone) and medical notes for a trip. Only you see it,
--   unless you tick "Share with the group".
-- * checkin_requests + trip_checkins: anyone on the trip can ask everyone to
--   check in ("Everyone OK?"); each person answers "I'm safe" or "I need
--   help" within 24 hours. Everyone on the trip sees the answers. A request
--   tells everyone else; "I need help" tells everyone at once. At most one
--   open request per trip, and one new request per person every 10 minutes.
-- * Tripley is not an emergency service; the app says to call local
--   emergency numbers.
--
-- Forward-only and additive.

create table if not exists public.trip_safety (
  trip_id uuid not null,
  user_id uuid not null default auth.uid(),
  contact_name text check (contact_name is null or char_length(btrim(contact_name)) between 1 and 80),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+?[0-9 ()./-]{3,40}$'),
  insurer text check (insurer is null or char_length(btrim(insurer)) between 1 and 80),
  policy_number text check (policy_number is null or char_length(btrim(policy_number)) between 1 and 60),
  assistance_phone text check (assistance_phone is null or assistance_phone ~ '^\+?[0-9 ()./-]{3,40}$'),
  medical_notes text check (medical_notes is null or char_length(btrim(medical_notes)) between 1 and 500),
  shared boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id),
  foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade
);
alter table public.trip_safety enable row level security;
drop policy if exists "safety: yours, or shared with the trip" on public.trip_safety;
create policy "safety: yours, or shared with the trip" on public.trip_safety for select to authenticated
  using (user_id = auth.uid() or (shared and public.is_trip_member(trip_id)));
drop policy if exists "safety: you add yours" on public.trip_safety;
create policy "safety: you add yours" on public.trip_safety for insert to authenticated
  with check (user_id = auth.uid() and public.is_trip_member(trip_id));
drop policy if exists "safety: you change yours" on public.trip_safety;
create policy "safety: you change yours" on public.trip_safety for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "safety: you remove yours" on public.trip_safety;
create policy "safety: you remove yours" on public.trip_safety for delete to authenticated
  using (user_id = auth.uid());
revoke all on public.trip_safety from public, anon, authenticated;
grant select, delete on public.trip_safety to authenticated;
grant insert (trip_id, contact_name, contact_phone, insurer, policy_number, assistance_phone, medical_notes, shared) on public.trip_safety to authenticated;
grant update (contact_name, contact_phone, insurer, policy_number, assistance_phone, medical_notes, shared) on public.trip_safety to authenticated;

create or replace function public.touch_trip_safety()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.contact_name := nullif(btrim(new.contact_name), '');
  new.contact_phone := nullif(btrim(new.contact_phone), '');
  new.insurer := nullif(btrim(new.insurer), '');
  new.policy_number := nullif(btrim(new.policy_number), '');
  new.assistance_phone := nullif(btrim(new.assistance_phone), '');
  new.medical_notes := nullif(btrim(new.medical_notes), '');
  return new;
end;
$$;
drop trigger if exists trip_safety_touch on public.trip_safety;
create trigger trip_safety_touch before insert or update on public.trip_safety
  for each row execute function public.touch_trip_safety();
revoke execute on function public.touch_trip_safety() from public, anon, authenticated;

create table if not exists public.checkin_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  message text check (message is null or char_length(btrim(message)) between 1 and 200),
  created_at timestamptz not null default now(),
  closes_at timestamptz not null default now() + interval '24 hours'
);
create index if not exists checkin_requests_trip_idx on public.checkin_requests (trip_id, created_at desc);

create table if not exists public.trip_checkins (
  request_id uuid not null references public.checkin_requests (id) on delete cascade,
  trip_id uuid not null,
  user_id uuid not null,
  status text not null check (status in ('safe', 'need_help')),
  note text check (note is null or char_length(btrim(note)) between 1 and 200),
  at timestamptz not null default now(),
  primary key (request_id, user_id),
  foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade
);
alter table public.checkin_requests enable row level security;
alter table public.trip_checkins enable row level security;
drop policy if exists "checkin requests: the trip reads them" on public.checkin_requests;
create policy "checkin requests: the trip reads them" on public.checkin_requests for select to authenticated
  using (public.is_trip_member(trip_id));
drop policy if exists "checkins: the trip reads them" on public.trip_checkins;
create policy "checkins: the trip reads them" on public.trip_checkins for select to authenticated
  using (public.is_trip_member(trip_id));
revoke all on public.checkin_requests from public, anon, authenticated;
revoke all on public.trip_checkins from public, anon, authenticated;
grant select on public.checkin_requests, public.trip_checkins to authenticated;

-- "Everyone OK?": tells everyone else on the trip.
create or replace function public.request_checkin(p_trip uuid, p_message text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips%rowtype;
  v_id uuid;
  v_who text;
begin
  select * into v_trip from public.trips where id = p_trip for update;
  if not found or not public.is_trip_member(p_trip) then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  select id into v_id from public.checkin_requests where trip_id = p_trip and closes_at > now() order by created_at desc limit 1;
  if found then
    return v_id;
  end if;
  if exists (select 1 from public.checkin_requests where trip_id = p_trip and requested_by = auth.uid() and created_at > now() - interval '10 minutes') then
    raise exception 'You asked a moment ago. Try again in a few minutes.' using errcode = '54000';
  end if;
  insert into public.checkin_requests (trip_id, requested_by, message)
  values (p_trip, auth.uid(), nullif(btrim(left(p_message, 200)), ''))
  returning id into v_id;
  -- Asking counts as your own "I'm safe".
  insert into public.trip_checkins (request_id, trip_id, user_id, status) values (v_id, p_trip, auth.uid(), 'safe');
  v_who := public.display_name_of(auth.uid());
  insert into public.notifications (user_id, trip_id, kind, title, body, data)
  select m.user_id, p_trip, 'checkin_request', v_trip.name,
    v_who || ' asks: everyone OK? Tap to check in.' || coalesce(' "' || nullif(btrim(left(p_message, 200)), '') || '"', ''),
    jsonb_build_object('trip_id', p_trip, 'request_id', v_id)
  from public.trip_members m
  where m.trip_id = p_trip and m.user_id <> auth.uid();
  return v_id;
end;
$$;
revoke execute on function public.request_checkin(uuid, text) from public, anon;
grant execute on function public.request_checkin(uuid, text) to authenticated;

-- "I'm safe" or "I need help". Needing help tells everyone on the trip.
create or replace function public.answer_checkin(p_request uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.checkin_requests%rowtype;
  v_trip public.trips%rowtype;
  v_note text := nullif(btrim(left(p_note, 200)), '');
begin
  if p_status not in ('safe', 'need_help') then
    raise exception 'Answer "safe" or "need_help".' using errcode = '22023';
  end if;
  select * into v_req from public.checkin_requests where id = p_request;
  if not found or not public.is_trip_member(v_req.trip_id) then
    raise exception 'Check-in not found.' using errcode = 'P0002';
  end if;
  if v_req.closes_at <= now() then
    raise exception 'This check-in has closed.' using errcode = '22023';
  end if;
  insert into public.trip_checkins (request_id, trip_id, user_id, status, note)
  values (p_request, v_req.trip_id, auth.uid(), p_status, v_note)
  on conflict (request_id, user_id) do update set status = excluded.status, note = excluded.note, at = now();
  select * into v_trip from public.trips where id = v_req.trip_id;
  if p_status = 'need_help' then
    insert into public.notifications (user_id, trip_id, kind, title, body, data)
    select m.user_id, v_req.trip_id, 'checkin_help', v_trip.name,
      public.display_name_of(auth.uid()) || ' needs help' || coalesce(': ' || v_note, '.'),
      jsonb_build_object('trip_id', v_req.trip_id, 'request_id', p_request)
    from public.trip_members m
    where m.trip_id = v_req.trip_id and m.user_id <> auth.uid();
  end if;
end;
$$;
revoke execute on function public.answer_checkin(uuid, text, text) from public, anon;
grant execute on function public.answer_checkin(uuid, text, text) to authenticated;
