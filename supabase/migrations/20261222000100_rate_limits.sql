-- Request limits that hold across restarts, deploys and several copies of the
-- web server (they used to be counted in each server's memory).
--
-- * rate_hits: one row per bucket, e.g. 'share:<hash of the visitor's address>'.
--   Buckets never hold a raw address: the web server hashes it first. Rows
--   older than a day are deleted every hour.
-- * rate_hit(bucket, limit, window): counts one request and says whether it's
--   allowed. A fixed window: the first request after the window has passed
--   starts a new one. The upsert locks the row, so requests arriving at the
--   same moment are counted one at a time (no double spending).
--   rate_hit(..., p_count => false) only checks, without counting.
-- * Only the service role (the web server's own database connection) can use
--   them; nothing is readable by app users.
--
-- Forward-only and additive.

create table if not exists public.rate_hits (
  bucket text primary key check (char_length(bucket) between 1 and 200),
  hits integer not null default 0,
  window_start timestamptz not null default now()
);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from public, anon, authenticated;

create or replace function public.rate_hit(p_bucket text, p_limit integer, p_window_seconds integer, p_count boolean default true)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window interval := make_interval(secs => greatest(coalesce(p_window_seconds, 60), 1));
  v_hits integer;
begin
  if p_bucket is null or char_length(p_bucket) not between 1 and 200 then
    raise exception 'A bucket name is needed.' using errcode = '22023';
  end if;
  if not coalesce(p_count, true) then
    select case when window_start > now() - v_window then hits else 0 end into v_hits
    from public.rate_hits where bucket = p_bucket;
    return coalesce(v_hits, 0) < greatest(coalesce(p_limit, 1), 1);
  end if;
  insert into public.rate_hits as r (bucket, hits, window_start)
  values (p_bucket, 1, now())
  on conflict (bucket) do update set
    hits = case when r.window_start <= now() - v_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start <= now() - v_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= greatest(coalesce(p_limit, 1), 1);
end;
$$;
revoke execute on function public.rate_hit(text, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.rate_hit(text, integer, integer, boolean) to service_role;

create or replace function public.prune_rate_hits()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.rate_hits where window_start < now() - interval '1 day';
$$;
revoke execute on function public.prune_rate_hits() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'tripley-rate-hits-prune') then
      perform cron.unschedule('tripley-rate-hits-prune');
    end if;
    perform cron.schedule('tripley-rate-hits-prune', '17 * * * *', 'select public.prune_rate_hits()');
  end if;
end;
$$;
