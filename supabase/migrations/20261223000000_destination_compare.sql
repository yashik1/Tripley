-- Comparing destinations: a "Where to?" poll whose options are places, and
-- each person's own estimates for them.
--
-- * trip_polls.kind: 'general' (every poll so far) or 'destination'.
--   Destination polls are ranked polls (Borda count, as before), so the
--   group's order of preference decides, not just first choices.
-- * poll_options.lat / lng: the place's map point, when it was picked from
--   address search (both or neither).
-- * destination_estimates: one row per person per place, all per person and
--   in the trip's currency when saved: getting there and back, a night's
--   stay, a day's spending (food, local transport, sights), how many hours
--   getting there takes, and a note. These are the group's own guesses,
--   never prices: the app shows them as estimates, with who made each and
--   when. Everyone on the trip reads them; each person changes only theirs,
--   through set_destination_estimate(). Leaving the trip (or deleting the
--   account) removes them.
-- * trip_polls.count_rule, for ranked polls: 'points' (every place in
--   everyone's order scores, the Borda count used so far) or 'firsts' (most
--   first choices wins; a tie goes to the one with more points). Whoever
--   starts a "Where to?" poll picks it; it can't change once the poll is
--   out, and the app says which rule is used.
-- * create_destination_poll(trip, question, places, closes_at, allow_change,
--   rule): create_poll() with the same checks (on the trip, trip not over,
--   2–8 different options, not too many polls at once), then ranked, of kind
--   'destination', with each place's map point and the rule.

alter table public.trip_polls add column if not exists kind text not null default 'general';
alter table public.trip_polls drop constraint if exists trip_polls_kind_check;
alter table public.trip_polls add constraint trip_polls_kind_check check (kind in ('general', 'destination'));
alter table public.trip_polls add column if not exists count_rule text not null default 'points';
alter table public.trip_polls drop constraint if exists trip_polls_count_rule_check;
alter table public.trip_polls add constraint trip_polls_count_rule_check check (count_rule in ('points', 'firsts'));

alter table public.poll_options add column if not exists lat double precision;
alter table public.poll_options add column if not exists lng double precision;
alter table public.poll_options drop constraint if exists poll_options_point_check;
alter table public.poll_options add constraint poll_options_point_check
  check ((lat is null) = (lng is null) and (lat is null or (lat between -90 and 90 and lng between -180 and 180)));

create table if not exists public.destination_estimates (
  option_id uuid not null references public.poll_options (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  travel_minor bigint check (travel_minor between 0 and 100000000),
  night_minor bigint check (night_minor between 0 and 100000000),
  day_minor bigint check (day_minor between 0 and 100000000),
  travel_hours numeric(4, 1) check (travel_hours between 0 and 72),
  note text check (char_length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (option_id, user_id),
  foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade,
  check (travel_minor is not null or night_minor is not null or day_minor is not null or travel_hours is not null or note is not null)
);
create index if not exists destination_estimates_trip_idx on public.destination_estimates (trip_id);

alter table public.destination_estimates enable row level security;
drop policy if exists "destination estimates: people on the trip read them" on public.destination_estimates;
create policy "destination estimates: people on the trip read them" on public.destination_estimates
  for select to authenticated using (public.is_trip_member(trip_id));
revoke all on public.destination_estimates from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.destination_estimates from authenticated;
grant select on public.destination_estimates to authenticated;

create or replace function public.create_destination_poll(
  p_trip uuid,
  p_question text,
  p_places jsonb,
  p_closes_at timestamptz default null,
  p_allow_change boolean default true,
  p_rule text default 'points'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll uuid;
  v_place jsonb;
  v_labels text[] := '{}';
  v_lat float8;
  v_lng float8;
begin
  if p_rule is null or p_rule not in ('points', 'firsts') then
    raise exception 'Choose how the votes are counted.' using errcode = '22023';
  end if;
  if p_places is null or jsonb_typeof(p_places) <> 'array' or jsonb_array_length(p_places) > 8 then
    raise exception 'Give 2 to 8 different places.' using errcode = '22023';
  end if;
  for v_place in select value from jsonb_array_elements(p_places) loop
    if jsonb_typeof(v_place) <> 'object' or jsonb_typeof(v_place -> 'label') is distinct from 'string' then
      raise exception 'Give 2 to 8 different places.' using errcode = '22023';
    end if;
    v_labels := v_labels || (v_place ->> 'label');
  end loop;

  -- The same checks and notifications as any poll.
  v_poll := public.create_poll(p_trip, p_question, v_labels, p_closes_at, p_allow_change, false);
  update public.trip_polls set ranked = true, kind = 'destination', count_rule = p_rule where id = v_poll;

  -- Map points, when they're real coordinates; otherwise the place has none.
  for v_place in select value from jsonb_array_elements(p_places) loop
    continue when jsonb_typeof(v_place -> 'lat') is distinct from 'number' or jsonb_typeof(v_place -> 'lng') is distinct from 'number';
    v_lat := (v_place ->> 'lat')::float8;
    v_lng := (v_place ->> 'lng')::float8;
    continue when v_lat not between -90 and 90 or v_lng not between -180 and 180;
    update public.poll_options set lat = v_lat, lng = v_lng
      where poll_id = v_poll and lower(label) = lower(left(btrim(v_place ->> 'label'), 120)) and lat is null;
  end loop;
  return v_poll;
end;
$$;
revoke execute on function public.create_destination_poll(uuid, text, jsonb, timestamptz, boolean, text) from public, anon;
grant execute on function public.create_destination_poll(uuid, text, jsonb, timestamptz, boolean, text) to authenticated;

-- Your estimates for one place (all empty removes them).
create or replace function public.set_destination_estimate(
  p_option uuid,
  p_travel bigint default null,
  p_night bigint default null,
  p_day bigint default null,
  p_hours numeric default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip uuid;
  v_kind text;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 200), '');
begin
  select o.trip_id, p.kind into v_trip, v_kind
    from public.poll_options o join public.trip_polls p on p.id = o.poll_id
    where o.id = p_option;
  if v_trip is null or not public.is_trip_member(v_trip) then
    raise exception 'You are not in this trip.' using errcode = '42501';
  end if;
  if v_kind <> 'destination' then
    raise exception 'Estimates are for places in a “Where to?” poll.' using errcode = '22023';
  end if;
  if not public.trip_is_active(v_trip) then
    raise exception 'This trip has ended.' using errcode = '22023';
  end if;
  if p_travel < 0 or p_night < 0 or p_day < 0 or p_travel > 100000000 or p_night > 100000000 or p_day > 100000000 then
    raise exception 'Enter amounts of 0 or more.' using errcode = '22023';
  end if;
  if p_hours < 0 or p_hours > 72 then
    raise exception 'Getting there takes between 0 and 72 hours.' using errcode = '22023';
  end if;

  if p_travel is null and p_night is null and p_day is null and p_hours is null and v_note is null then
    delete from public.destination_estimates where option_id = p_option and user_id = auth.uid();
    return;
  end if;
  insert into public.destination_estimates (option_id, trip_id, user_id, currency, travel_minor, night_minor, day_minor, travel_hours, note)
  values (p_option, v_trip, auth.uid(), (select base_currency from public.trips where id = v_trip), p_travel, p_night, p_day, round(p_hours, 1), v_note)
  on conflict (option_id, user_id) do update
    set currency = excluded.currency,
        travel_minor = excluded.travel_minor,
        night_minor = excluded.night_minor,
        day_minor = excluded.day_minor,
        travel_hours = excluded.travel_hours,
        note = excluded.note,
        updated_at = now();
end;
$$;
revoke execute on function public.set_destination_estimate(uuid, bigint, bigint, bigint, numeric, text) from public, anon;
grant execute on function public.set_destination_estimate(uuid, bigint, bigint, bigint, numeric, text) to authenticated;
