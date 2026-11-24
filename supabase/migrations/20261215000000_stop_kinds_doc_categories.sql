-- Plan stops get a type, a cost and a link; documents get a category and an
-- expiry date (the brief: "stop type, cost, link"; "insurance, ID, visa, with
-- expiry").
--
-- * itinerary_items.kind: transport, stay, activity, food, event, free_time or
--   note. Null for stops made before this (shown without a type), except those
--   added from a booking, which get one from the booking.
-- * cost_minor + cost_currency: what it costs, optional; both or neither. Only
--   information: it isn't a bill and doesn't change anyone's balance.
-- * url: a web link (https only, so a stop can't carry a javascript: or file:
--   link).
-- * trip_documents.category: ticket, booking, insurance, id, visa, health or
--   other; expires_on: when a passport, visa or insurance runs out. The app
--   starts ID, visa and health documents as "Only me".
--
-- Forward-only and additive.

alter table public.itinerary_items
  add column if not exists kind text check (kind is null or kind in ('transport', 'stay', 'activity', 'food', 'event', 'free_time', 'note')),
  add column if not exists cost_minor bigint check (cost_minor is null or cost_minor between 0 and 100000000000),
  add column if not exists cost_currency text check (cost_currency is null or cost_currency ~ '^[A-Z]{3}$'),
  add column if not exists url text check (url is null or (char_length(url) <= 500 and url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:]]*)?$'));
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'itinerary_cost_complete' and conrelid = 'public.itinerary_items'::regclass) then
    alter table public.itinerary_items add constraint itinerary_cost_complete check ((cost_minor is null) = (cost_currency is null));
  end if;
end;
$$;
grant insert (kind, cost_minor, cost_currency, url) on public.itinerary_items to authenticated;
grant update (kind, cost_minor, cost_currency, url) on public.itinerary_items to authenticated;

-- What kind of stop a booking makes.
create or replace function public.stop_kind_for_booking(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('flight', 'train', 'bus', 'ferry', 'car') then 'transport'
    when p_kind = 'stay' then 'stay'
    when p_kind = 'ticket' then 'event'
    else null
  end
$$;
revoke execute on function public.stop_kind_for_booking(text) from public, anon, authenticated;

-- A booking added to the plan (add_booking_to_plan links it afterwards) gives
-- the stop its type, unless someone already chose one.
create or replace function public.booking_stop_kind()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.itinerary_item_id is not null and new.itinerary_item_id is distinct from old.itinerary_item_id then
    update public.itinerary_items
    set kind = public.stop_kind_for_booking(new.kind)
    where id = new.itinerary_item_id and kind is null;
  end if;
  return new;
end;
$$;
drop trigger if exists trip_bookings_stop_kind on public.trip_bookings;
create trigger trip_bookings_stop_kind after update of itinerary_item_id on public.trip_bookings
  for each row execute function public.booking_stop_kind();
revoke execute on function public.booking_stop_kind() from public, anon, authenticated;

-- Stops already made from bookings. Their "updated" time stays as it was.
alter table public.itinerary_items disable trigger user;
update public.itinerary_items i
set kind = public.stop_kind_for_booking(b.kind)
from public.trip_bookings b
where b.itinerary_item_id = i.id and i.kind is null and public.stop_kind_for_booking(b.kind) is not null;
alter table public.itinerary_items enable trigger user;

alter table public.trip_documents
  add column if not exists category text not null default 'other' check (category in ('ticket', 'booking', 'insurance', 'id', 'visa', 'health', 'other')),
  add column if not exists expires_on date check (expires_on is null or expires_on between date '2000-01-01' and date '2100-12-31');
grant insert (category, expires_on) on public.trip_documents to authenticated;
grant update (category, expires_on) on public.trip_documents to authenticated;

-- Documents attached to a booking: a ticket for travel and events, otherwise a booking.
update public.trip_documents d
set category = case when b.kind in ('flight', 'train', 'bus', 'ferry', 'ticket') then 'ticket' else 'booking' end
from public.trip_bookings b
where d.booking_id = b.id and d.category = 'other';
