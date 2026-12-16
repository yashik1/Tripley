-- The app is now called Spasso ("Where group plans turn into easy memories").
-- The database's own messages (notifications and errors people can see) used
-- the old name, so the functions that write them are replaced here with the
-- new one, unchanged otherwise. Earlier migrations are left as they were
-- applied. Replacing a function keeps who may call it.

-- The reminder when someone's location has gone stale on an active trip.
create or replace function public.nudge_stale_sharers(
  p_live_minutes int default 60,
  p_saver_minutes int default 240,
  p_every_hours int default 6
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with stale as (
    select m.trip_id, m.user_id, t.name as trip_name, l.updated_at
    from public.trip_members m
    join public.trips t on t.id = m.trip_id
    join public.member_locations l on l.trip_id = m.trip_id and l.user_id = m.user_id
    where m.location_sharing
      and public.trip_is_active(m.trip_id)
      and l.updated_at < now() - make_interval(
            mins => case m.sharing_mode when 'saver' then p_saver_minutes else p_live_minutes end)
      and (m.last_nudged_at is null or m.last_nudged_at < now() - make_interval(hours => p_every_hours))
  ),
  marked as (
    update public.trip_members m
      set last_nudged_at = now()
      from stale s
      where m.trip_id = s.trip_id and m.user_id = s.user_id
      returning m.trip_id, m.user_id
  )
  insert into public.notifications (user_id, trip_id, kind, title, body, data)
  select s.user_id, s.trip_id, 'location_stale', s.trip_name,
         'Your friends last saw you '
           || case
                when now() - s.updated_at < interval '2 hours'
                  then (extract(epoch from now() - s.updated_at) / 60)::int || ' min ago'
                else (extract(epoch from now() - s.updated_at) / 3600)::int || ' h ago'
              end
           || '. Open Spasso to keep sharing your location.',
         jsonb_build_object('trip_id', s.trip_id)
  from stale s
  join marked k on k.trip_id = s.trip_id and k.user_id = s.user_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The month of Pro for a friend's invite: both get a notification.
create or replace function public.reward_referral(p_referred uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref public.referrals%rowtype;
begin
  select * into v_ref from public.referrals where referred_id = p_referred and rewarded_at is null for update;
  if not found then
    return false;
  end if;
  if not exists (
    select 1 from public.trip_members m
    where m.user_id = p_referred and (select count(*) from public.trip_members o where o.trip_id = m.trip_id) >= 2
  ) then
    return false;
  end if;
  if (select count(*) from public.referrals r where r.referrer_id = v_ref.referrer_id and r.rewarded_at > now() - interval '365 days') >= 6 then
    return false;
  end if;
  update public.referrals set rewarded_at = now() where referred_id = p_referred;
  insert into public.accounts (user_id) values (v_ref.referrer_id), (p_referred) on conflict (user_id) do nothing;
  update public.accounts
    set bonus_pro_until = greatest(coalesce(bonus_pro_until, now()), now()) + interval '30 days', updated_at = now()
    where user_id in (v_ref.referrer_id, p_referred);
  perform public.notify(v_ref.referrer_id, null, 'referral_reward', 'A month of Spasso Pro',
    public.display_name_of(p_referred) || ' is planning a trip with Spasso thanks to you. You both get a month of Pro.', '{}'::jsonb);
  perform public.notify(p_referred, null, 'referral_reward', 'A month of Spasso Pro',
    'Thanks for joining from ' || public.display_name_of(v_ref.referrer_id) || '’s invite. You both get a month of Pro.', '{}'::jsonb);
  return true;
end;
$$;

-- The message when a Trip Fun feature needs Pro.
create or replace function public.require_trip_fun_feature(p_feature text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.trip_feature_catalog f where f.feature_key = p_feature and f.enabled) then
    raise exception 'This Trip Fun feature is turned off.' using errcode = '42501';
  end if;
  if not public.trip_fun_feature_available(p_feature, auth.uid()) then
    raise exception 'This Trip Fun feature is part of Spasso Pro.' using errcode = '42501';
  end if;
end;
$$;

-- The admin page: only for the team.
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not public.is_app_admin() then
    raise exception 'Only for Spasso admins.' using errcode = '42501';
  end if;
  with started as (
    select
      tr.id,
      (select count(*) from public.trip_members m where m.trip_id = tr.id) as members,
      (select count(*) from public.bills b
         where b.trip_id = tr.id and b.bill_date between tr.starts_on and coalesce(tr.ends_on, tr.starts_on))
      + (select count(*) from public.itinerary_items i
         where i.trip_id = tr.id and i.day between tr.starts_on and coalesce(tr.ends_on, tr.starts_on)) as activity,
      exists (select 1 from public.trip_members m join public.app_admins a on a.user_id = m.user_id where m.trip_id = tr.id) as with_admin
    from public.trips tr
    where tr.starts_on is not null and tr.starts_on <= current_date
  ),
  real_trips as (
    select s.with_admin from started s where s.members >= 3 and s.activity >= 5
  )
  select jsonb_build_object(
    'goal', 50,
    'real_trips', (select count(*) from real_trips r where not r.with_admin),
    'real_trips_with_admins', (select count(*) from real_trips r where r.with_admin),
    'people', (select count(*) from public.profiles p where p.deleted_at is null),
    'trips', (select count(*) from public.trips),
    'feedback_week', (select count(*) from public.feedback f where f.created_at > now() - interval '7 days')
  ) into v;
  return v;
end;
$$;

create or replace function public.admin_feedback(p_before timestamptz default null, p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_app_admin() then
    raise exception 'Only for Spasso admins.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id)
    from (
      select f.id, f.message, f.screen, f.app_version, f.platform, f.screenshot_path, f.created_at,
             coalesce(nullif(btrim(p.display_name), ''), 'Someone') as sender
      from public.feedback f
      join public.profiles p on p.id = f.user_id
      where p_before is null or f.created_at < p_before
      order by f.created_at desc, f.id
      limit least(greatest(coalesce(p_limit, 50), 1), 100)
    ) x
  ), '[]'::jsonb);
end;
$$;
