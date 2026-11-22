-- AI helpers (receipt reading, booking reading, plan drafts) for everyone,
-- for now, on Tripley's own Ollama model; switchable back to Pro.
--
-- * The switch is the 'ai_helpers' row of trip_feature_catalog:
--     minimum_plan 'free'  -> everyone: Pro gets the function's monthly limit
--                             (60), everyone else ai_free_monthly_limit() (15)
--     minimum_plan 'pro'   -> Pro only (as before)
--     enabled false        -> off for everyone
--   Back to Pro later:
--     update public.trip_feature_catalog set minimum_plan = 'pro' where feature_key = 'ai_helpers';
-- * A small model on a CPU can take a minute or two, so the functions answer
--   "working" and finish in the background. The app checks back with
--   ai_request_status(), which returns the result or why it failed. The
--   functions record that reason with fail_ai_scan() (a release that keeps it).
--
-- Forward-only and additive: new columns are nullable, release_ai_scan stays
-- for older function versions.

-- ---------------------------------------------------------------------------
-- 1. The switch, and the free allowance
-- ---------------------------------------------------------------------------
insert into public.trip_feature_catalog (feature_key, title, enabled, minimum_plan)
values ('ai_helpers', 'AI helpers: receipts, bookings and plan drafts', true, 'free')
on conflict (feature_key) do nothing;

-- AI requests a month for accounts without Pro, while AI helpers are free.
-- (The app's copy says the same: src/lib/ai-access.ts.)
create or replace function public.ai_free_monthly_limit()
returns int
language sql
immutable
set search_path = ''
as $$
  select 15
$$;

-- ---------------------------------------------------------------------------
-- 2. What the app needs while it waits: the result, or why it failed
-- ---------------------------------------------------------------------------
alter table public.ai_scan_requests add column if not exists scans_left int;
alter table public.ai_scan_requests add column if not exists error_code text;
alter table public.ai_scan_requests add column if not exists error_message text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ai_scan_requests_error_code_check') then
    alter table public.ai_scan_requests
      add constraint ai_scan_requests_error_code_check check (error_code is null or error_code ~ '^[a-z_]{1,32}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ai_scan_requests_error_message_check') then
    alter table public.ai_scan_requests
      add constraint ai_scan_requests_error_message_check check (error_message is null or char_length(error_message) <= 300);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. reserve_ai_scan: free or Pro, by the switch (otherwise unchanged)
-- ---------------------------------------------------------------------------
-- Returns {"status": reserved | done | in_progress | pro_required | unavailable
--                    | not_member | quota_exceeded | rate_limited | bad_request, ...}.
-- p_limit is Pro's monthly allowance.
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
  if p_path is null or p_path !~ ('^' || p_trip::text || '/([A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp|pdf)|ai-plan-[0-9a-f-]{36})$') then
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
-- 4. fail_ai_scan: give the request back, and keep why it failed
-- ---------------------------------------------------------------------------
create or replace function public.fail_ai_scan(p_user uuid, p_request uuid, p_code text, p_message text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period text;
begin
  -- Same lock order as reserve_ai_scan (account, then request).
  perform 1 from public.accounts where user_id = p_user for update;
  update public.ai_scan_requests
    set status = 'released',
        finished_at = now(),
        error_code = case when p_code ~ '^[a-z_]{1,32}$' then p_code else 'ai_error' end,
        error_message = left(coalesce(nullif(btrim(p_message), ''), 'Something went wrong. Try again.'), 300)
    where id = p_request and user_id = p_user and status = 'reserved'
    returning period into v_period;
  if not found then
    return false;
  end if;
  update public.accounts
    set ai_scans_used = greatest(0, ai_scans_used - 1), updated_at = now()
    where user_id = p_user and ai_scans_period = v_period;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. ai_request_status: the app checks back on its own request
-- ---------------------------------------------------------------------------
-- Returns {"status": "working"}, {"status": "done", "result": ..., "scans_left": n},
-- {"status": "failed", "code": ..., "message": ...} or {"status": "unknown"}.
-- Only the caller's own requests; a read that never finished (the function
-- stopped) is given back after 8 minutes and reported as taking too long.
create or replace function public.ai_request_status(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_req public.ai_scan_requests%rowtype;
  v_late text := 'This took too long. Try again.';
begin
  if v_user is null or p_request is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into v_req from public.ai_scan_requests where id = p_request and user_id = v_user;
  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;
  if v_req.status = 'done' then
    if v_req.result is null then
      return jsonb_build_object('status', 'unknown');
    end if;
    return jsonb_build_object('status', 'done', 'result', v_req.result, 'scans_left', greatest(0, coalesce(v_req.scans_left, 0)));
  end if;
  if v_req.status = 'reserved' then
    if v_req.created_at < now() - interval '8 minutes' then
      perform public.fail_ai_scan(v_user, p_request, 'timeout', v_late);
      return jsonb_build_object('status', 'failed', 'code', 'timeout', 'message', v_late);
    end if;
    return jsonb_build_object('status', 'working');
  end if;
  return jsonb_build_object(
    'status', 'failed',
    'code', coalesce(v_req.error_code, 'ai_error'),
    'message', coalesce(v_req.error_message, 'Something went wrong. Try again.')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.ai_free_monthly_limit() from public, anon, authenticated;
revoke execute on function public.reserve_ai_scan(uuid, uuid, uuid, text, int, int) from public, anon, authenticated;
revoke execute on function public.fail_ai_scan(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.ai_request_status(uuid) from public, anon;
grant execute on function public.ai_free_monthly_limit() to service_role;
grant execute on function public.reserve_ai_scan(uuid, uuid, uuid, text, int, int) to service_role;
grant execute on function public.fail_ai_scan(uuid, uuid, text, text) to service_role;
grant execute on function public.ai_request_status(uuid) to authenticated;
