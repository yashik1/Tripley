-- What each person wants from the trip, so the group (and the AI plan draft)
-- can plan around it: a budget, interests, pace, diet and access needs.
--
-- Privacy: budgets and needs are personal. Each person reads and edits only
-- their own answers. The group sees trip_prefs_summary(): how many answered
-- and who hasn't, the budget range only once at least three people gave one
-- (fewer would give each person's away), interest and pace counts, and the
-- diets and access needs as a list without names. The AI draft gets the same
-- summary, never names.
--
-- Forward-only and additive.

create table if not exists public.trip_member_prefs (
  trip_id uuid not null,
  user_id uuid not null default auth.uid(),
  -- For the whole trip, per person, in the trip's currency.
  budget_minor bigint check (budget_minor is null or budget_minor between 0 and 100000000000),
  interests text[] not null default '{}'
    check (interests <@ array['food', 'culture', 'history', 'nature', 'hiking', 'beach', 'nightlife', 'shopping', 'art', 'sports', 'relaxing', 'photography']::text[]
           and cardinality(interests) <= 12),
  pace text check (pace is null or pace in ('relaxed', 'balanced', 'packed')),
  diet text check (diet is null or char_length(btrim(diet)) between 1 and 120),
  access_needs text check (access_needs is null or char_length(btrim(access_needs)) between 1 and 300),
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id),
  foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade
);
alter table public.trip_member_prefs enable row level security;
drop policy if exists "prefs: your own" on public.trip_member_prefs;
create policy "prefs: your own" on public.trip_member_prefs for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_trip_member(trip_id));
revoke all on public.trip_member_prefs from public, anon, authenticated;
grant select, delete on public.trip_member_prefs to authenticated;
grant insert (trip_id, budget_minor, interests, pace, diet, access_needs) on public.trip_member_prefs to authenticated;
grant update (budget_minor, interests, pace, diet, access_needs) on public.trip_member_prefs to authenticated;

create or replace function public.touch_member_prefs()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.diet := nullif(btrim(new.diet), '');
  new.access_needs := nullif(btrim(new.access_needs), '');
  new.interests := array(select distinct unnest(new.interests) order by 1);
  return new;
end;
$$;
drop trigger if exists trip_member_prefs_touch on public.trip_member_prefs;
create trigger trip_member_prefs_touch before insert or update on public.trip_member_prefs
  for each row execute function public.touch_member_prefs();
revoke execute on function public.touch_member_prefs() from public, anon, authenticated;

-- The group's answers together, without names.
create or replace function public.trip_prefs_summary(p_trip uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_budgets bigint[];
  v_n int;
begin
  if not public.is_trip_member(p_trip) then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(p.budget_minor order by p.budget_minor), '{}') into v_budgets
  from public.trip_member_prefs p join public.trip_members m on m.trip_id = p.trip_id and m.user_id = p.user_id
  where p.trip_id = p_trip and p.budget_minor is not null;
  v_n := cardinality(v_budgets);
  return jsonb_build_object(
    'members', (select count(*) from public.trip_members m where m.trip_id = p_trip),
    'answered', (select count(*) from public.trip_member_prefs p join public.trip_members m on m.trip_id = p.trip_id and m.user_id = p.user_id where p.trip_id = p_trip),
    'waiting', coalesce((
      select jsonb_agg(m.user_id order by m.joined_at)
      from public.trip_members m
      where m.trip_id = p_trip and not exists (select 1 from public.trip_member_prefs p where p.trip_id = m.trip_id and p.user_id = m.user_id)
    ), '[]'::jsonb),
    'budget_count', v_n,
    'budget', case when v_n >= 3 then jsonb_build_object(
      'min', v_budgets[1],
      'median', case when v_n % 2 = 1 then v_budgets[(v_n + 1) / 2] else (v_budgets[v_n / 2] + v_budgets[v_n / 2 + 1]) / 2 end,
      'max', v_budgets[v_n]
    ) end,
    'interests', coalesce((
      select jsonb_agg(jsonb_build_object('interest', i, 'count', n) order by n desc, i)
      from (
        select unnest(p.interests) as i, count(*) as n
        from public.trip_member_prefs p join public.trip_members m on m.trip_id = p.trip_id and m.user_id = p.user_id
        where p.trip_id = p_trip group by 1
      ) x
    ), '[]'::jsonb),
    'pace', coalesce((
      select jsonb_object_agg(pace, n)
      from (
        select p.pace, count(*) as n
        from public.trip_member_prefs p join public.trip_members m on m.trip_id = p.trip_id and m.user_id = p.user_id
        where p.trip_id = p_trip and p.pace is not null group by 1
      ) x
    ), '{}'::jsonb),
    -- Shuffled into alphabetical order so the list doesn't follow who joined when.
    'diets', coalesce((
      select jsonb_agg(d order by d) from (
        select distinct lower(p.diet) as d
        from public.trip_member_prefs p join public.trip_members m on m.trip_id = p.trip_id and m.user_id = p.user_id
        where p.trip_id = p_trip and p.diet is not null
      ) x
    ), '[]'::jsonb),
    'access', coalesce((
      select jsonb_agg(a order by a) from (
        select distinct p.access_needs as a
        from public.trip_member_prefs p join public.trip_members m on m.trip_id = p.trip_id and m.user_id = p.user_id
        where p.trip_id = p_trip and p.access_needs is not null
      ) x
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.trip_prefs_summary(uuid) from public, anon;
grant execute on function public.trip_prefs_summary(uuid) to authenticated;
