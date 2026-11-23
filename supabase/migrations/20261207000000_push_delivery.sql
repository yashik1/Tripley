-- Push notifications for every new notification, without a dashboard webhook.
--
-- * A trigger on public.notifications asks the send-push function for each new
--   row, with pg_net (an asynchronous HTTP call: it never slows or blocks the
--   insert). It sends only the notification's id, to the address in
--   public.push_settings, which the deploy sets from PUSH_FUNCTION_URL (Railway's
--   private network: http://functions.railway.internal:<port>/send-push). No
--   address, or no pg_net: nothing is sent, and the notification is kept as usual.
-- * The function claims the notification with claim_notification_push() before
--   sending: it is marked pushed once, only within an hour of being made. So each
--   notification is pushed at most once, and a call naming anything else does
--   nothing (the function needs no shared secret for this).
--
-- Forward-only and additive. Notifications made before this are marked pushed.

alter table public.notifications add column if not exists pushed_at timestamptz;
update public.notifications set pushed_at = created_at where pushed_at is null;

do $$
begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net is not available (%): push notifications will not be sent from the database.', sqlerrm;
end;
$$;

-- One row: where the send-push function is. Only the database owner and the deploy change it.
create table if not exists public.push_settings (
  id boolean primary key default true check (id),
  function_url text check (function_url is null or (char_length(function_url) <= 300 and function_url ~ '^https?://[^[:space:]]+$')),
  updated_at timestamptz not null default now()
);
alter table public.push_settings enable row level security;
revoke all on public.push_settings from public, anon, authenticated;
insert into public.push_settings (id) values (true) on conflict (id) do nothing;

create or replace function public.push_new_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
begin
  select s.function_url into v_url from public.push_settings s where s.id;
  if v_url is null
     or not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'net' and p.proname = 'http_post') then
    return null;
  end if;
  begin
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  exception when others then
    -- A push is never worth losing the notification itself.
    raise warning 'push not requested for notification %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.push_new_notification();

-- The function's claim: the notification to push, once; nothing when it is
-- unknown, already pushed, or more than an hour old.
create or replace function public.claim_notification_push(p_id uuid)
returns table (id uuid, user_id uuid, kind text, title text, body text, data jsonb)
language sql
security definer
set search_path = ''
as $$
  update public.notifications n
    set pushed_at = now()
    where n.id = p_id and n.pushed_at is null and n.created_at > now() - interval '1 hour'
    returning n.id, n.user_id, n.kind, n.title, n.body, n.data
$$;

revoke execute on function public.push_new_notification() from public, anon, authenticated;
revoke execute on function public.claim_notification_push(uuid) from public, anon, authenticated;
grant execute on function public.claim_notification_push(uuid) to service_role;
