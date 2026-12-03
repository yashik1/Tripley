-- Ask about this trip (the trip copilot, supabase/functions/trip-copilot).
--
-- * reserve_ai_scan(): also accepts '<trip>/ai-ask-<uuid>' as what a request
--   is for, so a question uses the same monthly AI allowance, per-minute limit,
--   on/off switch and retry handling as receipts, bookings and plan drafts.
--   The function is otherwise unchanged from 20261210000000_email_bookings.sql
--   (create or replace keeps its grants: service role only).
--
-- Nothing else is stored: the answer is kept on the request row for a day,
-- like every AI result, so a retry returns it without charging again.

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
  if p_path is null or p_path !~ ('^' || p_trip::text || '/([A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp|pdf)|ai-plan-[0-9a-f-]{36}|ai-ask-[0-9a-f-]{36}|email-[0-9a-f-]{36})$') then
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
