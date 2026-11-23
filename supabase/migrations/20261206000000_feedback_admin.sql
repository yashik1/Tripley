-- In-app feedback ("Send feedback" in the profile), and an admin page that
-- shows it next to the payments milestone: 50 groups on a real trip.
--
-- * Admins are listed in public.app_admins. Nobody can add themselves; add one
--   by hand in SQL:
--     insert into public.app_admins (user_id)
--       select id from auth.users where email = '<the admin''s email>';
-- * A real trip (what the milestone counts): it has started, it has 3 or more
--   members, and 5 or more bills dated within it or plan stops on its days.
--   Trips an admin is on are counted apart, so the milestone only counts
--   groups the team doesn't know.
-- * Feedback goes with the account when it's deleted: the rows here, the
--   screenshots through account_files() (the app removes those first).
--
-- Forward-only and additive.

-- ---------------------------------------------------------------------------
-- 1. Admins
-- ---------------------------------------------------------------------------
create table if not exists public.app_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
-- No policies and no grants: only SQL run by the database owner changes it.
revoke all on public.app_admins from public, anon, authenticated;

create or replace function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid())
$$;

-- ---------------------------------------------------------------------------
-- 2. Feedback
-- ---------------------------------------------------------------------------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  -- The screen it was sent from, as a route pattern ("/trip/[id]/prepare"): no ids.
  screen text check (screen is null or (screen ~ '^/[]A-Za-z0-9/_[-]{0,119}$' and screen !~* '[0-9a-f]{8}-[0-9a-f]{4}-')),
  app_version text check (app_version is null or app_version ~ '^[0-9A-Za-z.+-]{1,40}$'),
  platform text check (platform is null or platform in ('android', 'ios', 'web')),
  -- A screenshot in the private "feedback" bucket, in the sender's own folder.
  screenshot_path text check (screenshot_path is null or screenshot_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$'),
  created_at timestamptz not null default now()
);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists feedback_user_idx on public.feedback (user_id, created_at desc);
alter table public.feedback enable row level security;

drop policy if exists "feedback: send your own" on public.feedback;
create policy "feedback: send your own"
  on public.feedback for insert to authenticated
  with check (
    user_id = auth.uid()
    and (screenshot_path is null or split_part(screenshot_path, '/', 1) = auth.uid()::text)
  );
drop policy if exists "feedback: yours, or all for admins" on public.feedback;
create policy "feedback: yours, or all for admins"
  on public.feedback for select to authenticated
  using (user_id = auth.uid() or public.is_app_admin());

revoke all on public.feedback from public, anon, authenticated;
grant select, insert on public.feedback to authenticated;

-- Ten a day each is plenty; the time is the server's.
create or replace function public.guard_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.feedback f where f.user_id = new.user_id and f.created_at > now() - interval '1 day') >= 10 then
    raise exception 'That’s a lot of feedback for one day. Thank you! Try again tomorrow.' using errcode = '54000';
  end if;
  new.message := btrim(new.message);
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists feedback_guard on public.feedback;
create trigger feedback_guard before insert on public.feedback
  for each row execute function public.guard_feedback();

-- Screenshots: private, images only, up to 5 MB.
insert into storage.buckets (id, name, public)
values ('feedback', 'feedback', false)
on conflict (id) do update set public = false;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    update storage.buckets
      set file_size_limit = 5 * 1024 * 1024,
          allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
      where id = 'feedback';
  end if;
end;
$$;

drop policy if exists "feedback: upload to your own folder" on storage.objects;
create policy "feedback: upload to your own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "feedback: yours, or all for admins" on storage.objects;
create policy "feedback: yours, or all for admins"
  on storage.objects for select to authenticated
  using (bucket_id = 'feedback' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_app_admin()));
drop policy if exists "feedback: remove your own" on storage.objects;
create policy "feedback: remove your own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'feedback' and owner = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Deleting an account takes its feedback with it
-- ---------------------------------------------------------------------------
create or replace function public.handle_profile_deleted_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.feedback where user_id = new.id;
    delete from public.app_admins where user_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_deleted_feedback on public.profiles;
create trigger profiles_deleted_feedback after update of deleted_at on public.profiles
  for each row execute function public.handle_profile_deleted_feedback();

-- Your files to delete with your account: as before, plus feedback screenshots.
create or replace function public.account_files(p_user uuid)
returns table (bucket text, path text)
language sql
stable
security definer
set search_path = ''
as $$
  with doomed as (
    select m.trip_id
    from public.trip_members m
    where m.user_id = p_user
      and not exists (select 1 from public.trip_members o where o.trip_id = m.trip_id and o.user_id <> p_user)
  ),
  kept as (
    select 'trip-photos'::text as bucket, t.cover_path as path
    from public.trips t
    where t.cover_path is not null and t.id not in (select d.trip_id from doomed d)
    union all
    select 'receipts'::text, b.receipt_path
    from public.bills b
    where b.receipt_path is not null and b.trip_id not in (select d.trip_id from doomed d)
  )
  select o.bucket_id::text, o.name::text
  from storage.objects o
  where o.owner = p_user
    and o.bucket_id in ('avatars', 'receipts', 'trip-photos', 'trip-docs', 'feedback')
    and not exists (select 1 from kept k where k.bucket = o.bucket_id and k.path = o.name)
$$;

-- ---------------------------------------------------------------------------
-- 4. The admin page
-- ---------------------------------------------------------------------------
-- {"goal": 50, "real_trips": n, "real_trips_with_admins": n, "people": n,
--  "trips": n, "feedback_week": n}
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
    raise exception 'Only for Tripley admins.' using errcode = '42501';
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

-- The newest feedback first, a page at a time (p_before: the last one's created_at).
create or replace function public.admin_feedback(p_before timestamptz default null, p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_app_admin() then
    raise exception 'Only for Tripley admins.' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- 5. Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.is_app_admin() from public, anon;
revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.admin_feedback(timestamptz, int) from public, anon;
revoke execute on function public.guard_feedback() from public, anon, authenticated;
revoke execute on function public.handle_profile_deleted_feedback() from public, anon, authenticated;
revoke execute on function public.account_files(uuid) from public, anon, authenticated;
grant execute on function public.is_app_admin() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_feedback(timestamptz, int) to authenticated;
