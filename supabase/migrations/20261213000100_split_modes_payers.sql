-- More ways to split and pay a bill.
--
-- * Split by exact amounts, percentages or shares (split_mode values added in
--   20261213000000_split_modes_enum.sql). The app works out each person's
--   amount (largest-remainder rounding, src/lib/split.ts); save_bill checks
--   they add up, as before. bill_shares.input keeps what was typed (the
--   amount, basis points, or number of shares) so the bill edits the same way.
-- * Several payers: bill_payers holds what each paid, when more than one did.
--   bills.paid_by stays the one who paid most, for older apps and anything
--   that shows one name. Not with a kitty (the kitty is the only payer).
-- * bill_paid_amounts: what each person paid for each bill (the payers, or
--   else paid_by with the whole total). trip_net_balances uses it, so
--   settle-up reminders count several payers too.
--
-- Forward-only and additive.

alter table public.bill_shares add column if not exists input bigint;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bill_shares_input_check') then
    alter table public.bill_shares add constraint bill_shares_input_check check (input is null or input >= 0);
  end if;
end;
$$;

create table if not exists public.bill_payers (
  bill_id uuid not null references public.bills (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  amount_base_minor bigint not null check (amount_base_minor >= 0),
  primary key (bill_id, user_id)
);
create index if not exists bill_payers_user_idx on public.bill_payers (user_id);
alter table public.bill_payers enable row level security;
drop policy if exists "bill payers: whoever can read the bill" on public.bill_payers;
create policy "bill payers: whoever can read the bill" on public.bill_payers for select to authenticated
  using (public.can_read_bill(bill_id));
revoke all on public.bill_payers from public, anon, authenticated;
grant select on public.bill_payers to authenticated;

create or replace view public.bill_paid_amounts with (security_invoker = true) as
  select b.id as bill_id, b.trip_id, p.user_id, p.amount_base_minor
  from public.bills b join public.bill_payers p on p.bill_id = b.id
  union all
  select b.id, b.trip_id, b.paid_by, b.total_base_minor
  from public.bills b
  where not exists (select 1 from public.bill_payers p where p.bill_id = b.id);
revoke all on public.bill_paid_amounts from public, anon;
grant select on public.bill_paid_amounts to authenticated;

-- Net position per person: what they paid, minus their shares, plus payments.
-- (Same result as before for one payer; see 20261123000000_settle_up_reminders.sql.)
create or replace function public.trip_net_balances(p_trip uuid)
returns table (user_id uuid, net_minor bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with moves as (
    select pa.user_id, pa.amount_base_minor as amount
    from public.bill_paid_amounts pa
    where pa.trip_id = p_trip
    union all
    select s.user_id, -s.amount_base_minor
    from public.bill_shares s join public.bills b on b.id = s.bill_id
    where b.trip_id = p_trip
    union all
    select st.from_user, st.amount_base_minor from public.settlements st
    where st.trip_id = p_trip and st.status <> 'disputed'
    union all
    select st.to_user, -st.amount_base_minor from public.settlements st
    where st.trip_id = p_trip and st.status <> 'disputed'
  )
  select m.user_id, sum(m.amount)::bigint
  from moves m
  group by m.user_id
$$;

-- save_bill: as in 20261208000000_trip_budget.sql, plus the new modes, what
-- was typed per person, and several payers.
create or replace function public.save_bill(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_existing public.bills%rowtype;
  v_bill_id uuid := public.try_uuid(nullif(p ->> 'id', ''));
  v_is_new boolean := v_bill_id is null;
  v_client_id uuid := public.try_uuid(nullif(p ->> 'client_id', ''));
  v_kitty_id uuid := public.try_uuid(nullif(p ->> 'kitty_id', ''));
  v_kitty public.trip_kitties%rowtype;
  v_paid_by uuid := public.try_uuid(p ->> 'paid_by');
  v_title text := btrim(coalesce(p ->> 'title', ''));
  v_currency text := upper(btrim(coalesce(p ->> 'currency', '')));
  v_rate numeric := coalesce(nullif(p ->> 'fx_rate', '')::numeric, 1);
  v_fx_source text := nullif(p ->> 'fx_source', '');
  v_fx_locked_at timestamptz;
  v_mode public.split_mode := (p ->> 'split_mode')::public.split_mode;
  v_tax bigint := coalesce((p ->> 'tax_minor')::bigint, 0);
  v_service bigint := coalesce((p ->> 'service_minor')::bigint, 0);
  v_tip bigint := coalesce((p ->> 'tip_minor')::bigint, 0);
  v_discount bigint := coalesce((p ->> 'discount_minor')::bigint, 0);
  v_total bigint := (p ->> 'total_minor')::bigint;
  v_total_base bigint := (p ->> 'total_base_minor')::bigint;
  v_items jsonb := coalesce(p -> 'items', '[]'::jsonb);
  v_shares jsonb := coalesce(p -> 'shares', '[]'::jsonb);
  -- Several payers: [{user_id, amount_minor, amount_base_minor}]; none or one means paid_by alone.
  v_payers jsonb := coalesce(p -> 'payers', '[]'::jsonb);
  v_multi boolean;
  v_source text := coalesce(nullif(p ->> 'source', ''), 'manual');
  v_category text := lower(btrim(coalesce(p ->> 'category', '')));
  v_subtotal bigint;
  v_sum bigint;
  v_sum_base bigint;
  v_expected_base numeric;
  v_item jsonb;
  v_item_id uuid;
  v_pos int := 0;
begin
  if v_uid is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;

  -- Already saved (a retry of a bill saved offline): return it, change nothing.
  if v_is_new and v_client_id is not null then
    select b.id into v_bill_id from public.bills b where b.client_id = v_client_id;
    if found then
      if not public.can_read_bill(v_bill_id) then
        raise exception 'Bill not found.' using errcode = 'P0002';
      end if;
      return v_bill_id;
    end if;
  end if;

  select * into v_trip from public.trips where id = public.try_uuid(p ->> 'trip_id');
  if not found or not public.is_member_of(v_trip.id, v_uid) then
    raise exception 'You are not in this trip.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payers) <> 'array' then
    raise exception 'Malformed bill.' using errcode = '22023';
  end if;
  v_multi := jsonb_array_length(v_payers) > 1;
  if v_multi then
    if exists (
      select 1 from jsonb_array_elements(v_payers) x
      where not public.is_member_of(v_trip.id, public.try_uuid(x ->> 'user_id'))
    ) then
      raise exception 'Everyone who paid must be in the trip.' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_array_elements(v_payers))
       <> (select count(distinct x ->> 'user_id') from jsonb_array_elements(v_payers) x) then
      raise exception 'Someone appears twice among who paid.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_payers) x
      where coalesce((x ->> 'amount_minor')::bigint, 0) <= 0 or coalesce((x ->> 'amount_base_minor')::bigint, -1) < 0
    ) then
      raise exception 'Each person who paid needs an amount.' using errcode = '22023';
    end if;
    -- The one who paid most stands for the bill where one name is shown.
    select public.try_uuid(x ->> 'user_id') into v_paid_by
    from jsonb_array_elements(v_payers) x
    order by (x ->> 'amount_minor')::bigint desc, x ->> 'user_id'
    limit 1;
  end if;
  if v_paid_by is null or not public.is_member_of(v_trip.id, v_paid_by) then
    raise exception 'The person who paid must be in the trip.' using errcode = '22023';
  end if;
  if v_title = '' then
    raise exception 'Give the bill a name.' using errcode = '22023';
  end if;
  if v_currency !~ '^[A-Z]{3}$' then
    raise exception 'Unknown currency.' using errcode = '22023';
  end if;
  if v_currency = v_trip.base_currency then
    v_rate := 1;
    v_fx_source := null;
  elsif v_fx_source is not null and v_fx_source not in ('ecb', 'manual') then
    v_fx_source := 'manual';
  end if;
  if v_rate <= 0 then
    raise exception 'The exchange rate must be positive.' using errcode = '22023';
  end if;
  if v_total is null or v_total < 0 or v_total_base is null or v_total_base < 0 then
    raise exception 'The bill total is missing.' using errcode = '22023';
  end if;
  if least(v_tax, v_service, v_tip, v_discount) < 0 then
    raise exception 'Tax, tip and discounts can''t be negative.' using errcode = '22023';
  end if;
  if v_category = '' then
    v_category := null;
  elsif v_category not in ('stay', 'transport', 'food', 'activities', 'shopping', 'other') then
    raise exception 'Unknown bill category.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_typeof(v_shares) <> 'array' then
    raise exception 'Malformed bill.' using errcode = '22023';
  end if;

  if not v_is_new then
    select * into v_existing from public.bills where id = v_bill_id for update;
    if not found or v_existing.trip_id <> v_trip.id then
      raise exception 'Bill not found.' using errcode = 'P0002';
    end if;
    if v_uid <> v_existing.created_by and v_uid <> v_existing.paid_by
       and not exists (select 1 from public.bill_payers bp where bp.bill_id = v_bill_id and bp.user_id = v_uid)
       and not public.is_trip_organizer(v_trip.id) then
      raise exception 'Only the person who added or paid this bill can edit it.' using errcode = '42501';
    end if;
  end if;

  -- Paid from the kitty? Editing keeps the bill's kitty unless the edit says otherwise.
  if not v_is_new and not (p ? 'kitty_id') then
    v_kitty_id := v_existing.kitty_id;
  end if;
  if v_kitty_id is not null and v_multi then
    raise exception 'A bill from the kitty has one payer: the kitty.' using errcode = '22023';
  end if;
  if v_kitty_id is not null then
    select * into v_kitty from public.trip_kitties where id = v_kitty_id;
    if not found or v_kitty.trip_id <> v_trip.id then
      raise exception 'That kitty is not in this trip.' using errcode = '22023';
    end if;
    -- New kitty spending must come from the current holder of an open kitty;
    -- older kitty bills can still be edited after it changes hands.
    if v_is_new or v_kitty_id is distinct from v_existing.kitty_id or v_paid_by <> v_existing.paid_by then
      if v_kitty.closed_at is not null then
        raise exception 'This kitty is closed.' using errcode = '22023';
      end if;
      if v_paid_by <> v_kitty.holder_id then
        raise exception 'Bills from the kitty are paid by the person holding it.' using errcode = '22023';
      end if;
    end if;
  end if;

  -- The rate is locked when first saved, and again only if the currency or rate changes.
  if v_currency = v_trip.base_currency then
    v_fx_locked_at := null;
  elsif not v_is_new and v_existing.currency = v_currency and v_existing.fx_rate = v_rate then
    v_fx_locked_at := coalesce(v_existing.fx_locked_at, v_existing.created_at);
    v_fx_source := coalesce(v_existing.fx_source, v_fx_source);
  else
    v_fx_locked_at := now();
  end if;

  -- Items
  if exists (
    select 1 from jsonb_array_elements(v_items) i
    where coalesce((i ->> 'line_total_minor')::bigint, -1) < 0
  ) then
    raise exception 'Every item needs a price.' using errcode = '22023';
  end if;
  select coalesce(sum((i ->> 'line_total_minor')::bigint), 0) into v_subtotal
  from jsonb_array_elements(v_items) i;

  if v_mode = 'itemized' then
    if jsonb_array_length(v_items) = 0 then
      raise exception 'Add at least one item.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_items) i
      where (i ->> 'line_total_minor')::bigint > 0
        and jsonb_array_length(coalesce(i -> 'shares', '[]'::jsonb)) = 0
    ) then
      raise exception 'Every item needs at least one person.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_items) i,
        jsonb_array_elements(coalesce(i -> 'shares', '[]'::jsonb)) s
      where not public.is_member_of(v_trip.id, public.try_uuid(s ->> 'user_id'))
         or coalesce((s ->> 'weight')::int, 1) not between 1 and 1000
    ) then
      raise exception 'Everyone in the split must be in the trip.' using errcode = '22023';
    end if;
    if v_total <> v_subtotal + v_tax + v_service + v_tip - v_discount then
      raise exception 'The total doesn''t match the items, tax and tip.' using errcode = '22023';
    end if;
  else
    -- Equal, exact amounts, percentages or shares: one total, no extras.
    v_subtotal := v_total;
    v_tax := 0; v_service := 0; v_tip := 0; v_discount := 0;
  end if;

  -- Shares
  if jsonb_array_length(v_shares) = 0 then
    raise exception 'Choose who is splitting this bill.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_shares) s
    where not public.is_member_of(v_trip.id, public.try_uuid(s ->> 'user_id'))
  ) then
    raise exception 'Everyone in the split must be in the trip.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(v_shares))
     <> (select count(distinct s ->> 'user_id') from jsonb_array_elements(v_shares) s) then
    raise exception 'Someone appears twice in the split.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_shares) s
    where coalesce((s ->> 'amount_minor')::bigint, -1) < 0
       or coalesce((s ->> 'amount_base_minor')::bigint, -1) < 0
  ) then
    raise exception 'Shares can''t be negative.' using errcode = '22023';
  end if;
  select sum((s ->> 'amount_minor')::bigint), sum((s ->> 'amount_base_minor')::bigint)
    into v_sum, v_sum_base
  from jsonb_array_elements(v_shares) s;
  if v_sum <> v_total then
    raise exception 'The shares don''t add up to the total.' using errcode = '22023';
  end if;
  if v_sum_base <> v_total_base then
    raise exception 'The converted shares don''t add up to the converted total.' using errcode = '22023';
  end if;
  -- What each person typed (kept so the bill can be edited the same way).
  if v_mode = 'percent' and coalesce((select sum((s ->> 'input')::bigint) from jsonb_array_elements(v_shares) s), 0) <> 10000 then
    raise exception 'The percentages must add up to 100%%.' using errcode = '22023';
  end if;
  if v_mode = 'shares' and exists (
    select 1 from jsonb_array_elements(v_shares) s where coalesce((s ->> 'input')::bigint, 0) not between 1 and 1000
  ) then
    raise exception 'Each share must be between 1 and 1000.' using errcode = '22023';
  end if;
  if v_multi then
    if (select sum((x ->> 'amount_minor')::bigint) from jsonb_array_elements(v_payers) x) <> v_total then
      raise exception 'What each person paid must add up to the total.' using errcode = '22023';
    end if;
    if (select sum((x ->> 'amount_base_minor')::bigint) from jsonb_array_elements(v_payers) x) <> v_total_base then
      raise exception 'What each person paid must add up to the converted total.' using errcode = '22023';
    end if;
  end if;
  v_expected_base := v_total * v_rate
    * (10::numeric ^ (public.currency_exponent(v_trip.base_currency) - public.currency_exponent(v_currency)));
  if abs(v_total_base - round(v_expected_base)) > 1 then
    raise exception 'The converted total doesn''t match the exchange rate.' using errcode = '22023';
  end if;

  -- Write
  if v_is_new then
    insert into public.bills (
      trip_id, paid_by, created_by, title, bill_date, currency, fx_rate, fx_source, fx_locked_at, split_mode,
      subtotal_minor, tax_minor, service_minor, tip_minor, discount_minor,
      total_minor, total_base_minor, receipt_path, source, notes, kitty_id, client_id, category
    ) values (
      v_trip.id, v_paid_by, v_uid, v_title,
      coalesce(nullif(p ->> 'bill_date', '')::date, current_date),
      v_currency, v_rate, v_fx_source, v_fx_locked_at, v_mode,
      v_subtotal, v_tax, v_service, v_tip, v_discount,
      v_total, v_total_base, nullif(p ->> 'receipt_path', ''), v_source, nullif(p ->> 'notes', ''),
      v_kitty_id, v_client_id, coalesce(v_category, 'other')
    ) returning id into v_bill_id;
  else
    update public.bills set
      paid_by = v_paid_by, title = v_title,
      bill_date = coalesce(nullif(p ->> 'bill_date', '')::date, bill_date),
      currency = v_currency, fx_rate = v_rate, fx_source = v_fx_source, fx_locked_at = v_fx_locked_at,
      split_mode = v_mode,
      subtotal_minor = v_subtotal, tax_minor = v_tax, service_minor = v_service,
      tip_minor = v_tip, discount_minor = v_discount,
      total_minor = v_total, total_base_minor = v_total_base,
      receipt_path = coalesce(nullif(p ->> 'receipt_path', ''), receipt_path),
      source = v_source, notes = nullif(p ->> 'notes', ''),
      kitty_id = v_kitty_id,
      -- An edit from an older app (no category) keeps the bill's category.
      category = coalesce(v_category, category)
    where id = v_bill_id;
    delete from public.bill_items where bill_id = v_bill_id;
    delete from public.bill_shares where bill_id = v_bill_id;
  end if;

  for v_item in select * from jsonb_array_elements(v_items) loop
    insert into public.bill_items (bill_id, position, name, quantity, line_total_minor)
    values (
      v_bill_id, v_pos, left(btrim(coalesce(v_item ->> 'name', '')), 200),
      coalesce(nullif(v_item ->> 'quantity', '')::numeric, 1),
      (v_item ->> 'line_total_minor')::bigint
    ) returning id into v_item_id;
    if v_mode = 'itemized' then
      insert into public.bill_item_shares (item_id, user_id, weight)
      select v_item_id, (s ->> 'user_id')::uuid, sum(coalesce((s ->> 'weight')::int, 1))
      from jsonb_array_elements(coalesce(v_item -> 'shares', '[]'::jsonb)) s
      group by (s ->> 'user_id')::uuid;
    end if;
    v_pos := v_pos + 1;
  end loop;

  insert into public.bill_shares (bill_id, user_id, amount_minor, amount_base_minor, input)
  select v_bill_id, (s ->> 'user_id')::uuid, (s ->> 'amount_minor')::bigint, (s ->> 'amount_base_minor')::bigint,
         case when v_mode in ('exact', 'percent', 'shares') then nullif(s ->> 'input', '')::bigint end
  from jsonb_array_elements(v_shares) s;

  delete from public.bill_payers where bill_id = v_bill_id;
  if v_multi then
    insert into public.bill_payers (bill_id, user_id, amount_minor, amount_base_minor)
    select v_bill_id, (x ->> 'user_id')::uuid, (x ->> 'amount_minor')::bigint, (x ->> 'amount_base_minor')::bigint
    from jsonb_array_elements(v_payers) x;
  end if;

  -- Tell everyone who owes something on this bill.
  insert into public.notifications (user_id, trip_id, kind, title, body, data)
  select (s ->> 'user_id')::uuid, v_trip.id,
         case when v_is_new then 'bill_added' else 'bill_updated' end,
         v_trip.name,
         public.display_name_of(v_uid)
           || case when v_is_new then ' added "' else ' updated "' end || v_title
           || case when v_kitty_id is not null then '" (paid from the kitty)' else '"' end
           || ' · your share ' || public.format_minor((s ->> 'amount_base_minor')::bigint, v_trip.base_currency),
         jsonb_build_object('trip_id', v_trip.id, 'bill_id', v_bill_id)
  from jsonb_array_elements(v_shares) s
  where (s ->> 'user_id')::uuid <> v_uid
    and (s ->> 'user_id')::uuid <> v_paid_by
    and (s ->> 'amount_base_minor')::bigint > 0;

  return v_bill_id;
end;
$$;
