-- Live flight status (the flight-status function, off until
-- FLIGHT_STATUS_API_KEY is set): the provider's answer per flight and day,
-- reused for 10 minutes so the paid API is called at most that often for any
-- flight, whoever asks. Only the function (service role) reads or writes it.
--
-- Forward-only and additive.

create table if not exists public.flight_status_cache (
  flight text not null check (flight ~ '^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$'),
  day date not null,
  data jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (flight, day)
);
alter table public.flight_status_cache enable row level security;
revoke all on public.flight_status_cache from public, anon, authenticated;
