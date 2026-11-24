-- Edit history: who added, changed or deleted a bill, who recorded,
-- confirmed or disputed a payment, and who joined or left (or changed role).
-- The brief asks for an audit trail of money and permissions.
--
-- * trip_audit: written only by triggers (nobody can insert, change or
--   delete rows), readable by everyone on the trip (who can already see the
--   bills, payments and members it describes). Votes stay out of it.
-- * summary: what it was (title, amounts, currency; for an edit, each field
--   that changed, before and after). People are ids, shown by name in the app.
-- * Kept with the trip; a deleted account's actions stay, shown as a former
--   member.
--
-- Forward-only and additive.

create table if not exists public.trip_audit (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  actor uuid references public.profiles (id) on delete set null,
  entity text not null check (entity in ('bill', 'settlement', 'member')),
  entity_id uuid,
  action text not null check (action in ('added', 'changed', 'deleted', 'paid', 'confirmed', 'disputed', 'joined', 'left', 'role')),
  summary jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists trip_audit_trip_idx on public.trip_audit (trip_id, at desc);
create index if not exists trip_audit_entity_idx on public.trip_audit (entity_id, at desc);
alter table public.trip_audit enable row level security;
drop policy if exists "audit: people on the trip read it" on public.trip_audit;
create policy "audit: people on the trip read it" on public.trip_audit for select to authenticated
  using (public.is_trip_member(trip_id));
revoke all on public.trip_audit from public, anon, authenticated;
grant select on public.trip_audit to authenticated;

-- Bills
create or replace function public.audit_bill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changes jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
    values (new.trip_id, auth.uid(), 'bill', new.id, 'added',
      jsonb_build_object('title', new.title, 'total_minor', new.total_minor, 'currency', new.currency, 'paid_by', new.paid_by));
    return new;
  elsif tg_op = 'DELETE' then
    -- Not when the whole trip is being deleted (its history goes with it).
    if exists (select 1 from public.trips where id = old.trip_id) then
      insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
      values (old.trip_id, auth.uid(), 'bill', old.id, 'deleted',
        jsonb_build_object('title', old.title, 'total_minor', old.total_minor, 'currency', old.currency));
    end if;
    return old;
  end if;
  -- Bills are only changed through save_bill(). A change made with nobody
  -- signed in (a data fix in a migration) isn't someone's edit.
  if auth.uid() is null then
    return new;
  end if;
  -- An edit: each field that changed, before and after. A save that changed
  -- only who's in the split (or who paid how much) still counts as an edit.
  if new.title is distinct from old.title then v_changes := v_changes || jsonb_build_object('title', jsonb_build_array(old.title, new.title)); end if;
  if new.total_minor is distinct from old.total_minor then v_changes := v_changes || jsonb_build_object('total_minor', jsonb_build_array(old.total_minor, new.total_minor)); end if;
  if new.currency is distinct from old.currency then v_changes := v_changes || jsonb_build_object('currency', jsonb_build_array(old.currency, new.currency)); end if;
  if new.paid_by is distinct from old.paid_by then v_changes := v_changes || jsonb_build_object('paid_by', jsonb_build_array(old.paid_by, new.paid_by)); end if;
  if new.split_mode is distinct from old.split_mode then v_changes := v_changes || jsonb_build_object('split_mode', jsonb_build_array(old.split_mode, new.split_mode)); end if;
  if new.category is distinct from old.category then v_changes := v_changes || jsonb_build_object('category', jsonb_build_array(old.category, new.category)); end if;
  if new.bill_date is distinct from old.bill_date then v_changes := v_changes || jsonb_build_object('bill_date', jsonb_build_array(old.bill_date, new.bill_date)); end if;
  insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
  values (new.trip_id, auth.uid(), 'bill', new.id, 'changed',
    jsonb_build_object('title', new.title, 'total_minor', new.total_minor, 'currency', new.currency, 'changes', v_changes));
  return new;
end;
$$;
drop trigger if exists bills_audit on public.bills;
create trigger bills_audit after insert or update or delete on public.bills
  for each row execute function public.audit_bill();

-- Payments
create or replace function public.audit_settlement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
    values (new.trip_id, auth.uid(), 'settlement', new.id, 'paid',
      jsonb_build_object('from', new.from_user, 'to', new.to_user, 'amount_base_minor', new.amount_base_minor, 'status', new.status));
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('confirmed', 'disputed') then
    insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
    values (new.trip_id, auth.uid(), 'settlement', new.id, new.status::text,
      jsonb_build_object('from', new.from_user, 'to', new.to_user, 'amount_base_minor', new.amount_base_minor));
  elsif tg_op = 'DELETE' then
    if exists (select 1 from public.trips where id = old.trip_id) then
      insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
      values (old.trip_id, auth.uid(), 'settlement', old.id, 'deleted',
        jsonb_build_object('from', old.from_user, 'to', old.to_user, 'amount_base_minor', old.amount_base_minor));
    end if;
    return old;
  end if;
  return new;
end;
$$;
drop trigger if exists settlements_audit on public.settlements;
create trigger settlements_audit after insert or update of status or delete on public.settlements
  for each row execute function public.audit_settlement();

-- Members
create or replace function public.audit_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
    values (new.trip_id, coalesce(auth.uid(), new.user_id), 'member', new.user_id, 'joined', jsonb_build_object('user', new.user_id, 'role', new.role));
  elsif tg_op = 'DELETE' then
    -- Not when the whole trip is being deleted (its history goes with it), or
    -- the profile itself is (an account removed outside the app).
    if exists (select 1 from public.trips where id = old.trip_id)
       and exists (select 1 from public.profiles where id = old.user_id) then
      insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
      values (old.trip_id, (select id from public.profiles where id = auth.uid()), 'member', old.user_id, 'left', jsonb_build_object('user', old.user_id));
    end if;
    return old;
  elsif new.role is distinct from old.role then
    insert into public.trip_audit (trip_id, actor, entity, entity_id, action, summary)
    values (new.trip_id, auth.uid(), 'member', new.user_id, 'role', jsonb_build_object('user', new.user_id, 'from', old.role, 'to', new.role));
  end if;
  return new;
end;
$$;
drop trigger if exists trip_members_audit on public.trip_members;
create trigger trip_members_audit after insert or update of role or delete on public.trip_members
  for each row execute function public.audit_member();

revoke execute on function public.audit_bill() from public, anon, authenticated;
revoke execute on function public.audit_settlement() from public, anon, authenticated;
revoke execute on function public.audit_member() from public, anon, authenticated;
