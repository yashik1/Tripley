-- Booking-email tokens that fit in an email address.
--
-- 20261222000000_token_hardening.sql made new tokens 32 hex characters. With
-- Postmark's own inbound address (32 characters before the @), the address
-- becomes 32 + "+" + 32 = 65 characters before the @, over email's limit of 64,
-- and the app refused to show it. So new tokens keep the same 128 random bits
-- but are written in lowercase base32 (a-z, 2-7): 26 characters, 59 in all.
--
-- * new_inbox_token(): the 32 random hex digits of random_hex32(), as 128 bits,
--   read 5 bits at a time (the last character has 3 random bits and 2 zeros).
-- * Tokens of 32 hex characters were never shown to anyone (the app only
--   showed 24-character ones), so they are replaced with new ones.
-- * 24-hex tokens made before 20261222000000 keep working.
-- * email_inbox_claim() accepts 24 hex or 26 base32 (copied from
--   20261222000000_token_hardening.sql; only the token check changes).

create or replace function public.new_inbox_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('abcdefghijklmnopqrstuvwxyz234567', substring(r.b from i * 5 + 1 for 5)::bit(5)::int + 1, 1), '' order by i)
  from (select (('x' || public.random_hex32())::bit(128) || B'00') as b) r, generate_series(0, 25) i
$$;
revoke execute on function public.new_inbox_token() from public, anon, authenticated;

alter table public.trip_inboxes drop constraint if exists trip_inboxes_token_format;
update public.trip_inboxes set token = public.new_inbox_token() where token ~ '^[0-9a-f]{32}$';
alter table public.trip_inboxes add constraint trip_inboxes_token_format check (token ~ '^([0-9a-f]{24}|[a-z2-7]{26})$');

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
  if p_token is null or p_token !~ '^([0-9a-f]{24}|[a-z2-7]{26})$' then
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
revoke execute on function public.email_inbox_claim(text, text, int) from public, anon, authenticated;
grant execute on function public.email_inbox_claim(text, text, int) to service_role;
