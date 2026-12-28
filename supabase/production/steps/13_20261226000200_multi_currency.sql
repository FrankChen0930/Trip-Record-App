-- Production copy. Source: supabase/phase2/20261226000200_multi_currency.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DESIGN / LOCAL ONLY. Not applied. Requires baseline + owner-applied hotfix RLS.
-- Production column types/FKs remain INFERRED (docs/database/SCHEMA.md).
-- No identifier rewrites. TWD has exponent 2; numeric round uses half away from zero.

alter table public.trips add column if not exists base_currency text not null default 'TWD' check (base_currency ~ '^[A-Z]{3}$');
alter table public.trip_expenses
  add column if not exists currency text not null default 'TWD' check (currency ~ '^[A-Z]{3}$'),
  add column if not exists amount_minor bigint,
  add column if not exists fx_rate_to_base numeric(18,8) check (fx_rate_to_base > 0 and fx_rate_to_base <> 'NaN'::numeric),
  add column if not exists fx_source text not null default 'none' check (fx_source in ('manual','none')),
  add column if not exists fx_recorded_at timestamptz,
  add column if not exists kind text not null default 'actual' check (kind in ('actual','planned','prepaid')),
  -- Extension for spec 4.2 category comparisons; not present in the initial currency draft.
  add column if not exists category text not null default 'other' check (category in ('flights','lodging','food','transport','tickets','shopping','other','custom')),
  add column if not exists custom_label text not null default '';
update public.trip_expenses set amount_minor = round(amount * 100)::bigint
where amount_minor is null and currency = 'TWD' and amount is not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conrelid='public.trip_expenses'::regclass and conname='currency_snapshot_consistent') then
    alter table public.trip_expenses add constraint currency_snapshot_consistent check (
      (fx_source='none' and fx_rate_to_base is null and fx_recorded_at is null)
      or (fx_source='manual' and fx_rate_to_base is not null and fx_recorded_at is not null));
  end if;
end $$;
-- Nullable amount_minor deliberately permits old clients to continue writing amount.
create table if not exists public.trip_fx_rates (
  trip_id uuid not null references public.trips(id),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  rate_to_base numeric(18,8) not null check (rate_to_base > 0 and rate_to_base <> 'NaN'::numeric),
  source text not null default 'manual' check (source = 'manual'),
  recorded_by uuid not null references public.trip_members(id),
  recorded_at timestamptz not null default now(),
  note text,
  primary key (trip_id,currency)
);
create table if not exists public.trip_category_budgets (
  trip_id uuid not null references public.trips(id),
  category text not null check (category in ('flights','lodging','food','transport','tickets','shopping','other','custom')),
  custom_label text not null default '',
  scope text not null default 'trip' check (scope in ('trip','person')),
  -- Empty key represents whole-trip budget; member IDs are UUID strings for person scope.
  member_id text not null default '',
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint not null check (amount_minor >= 0),
  check ((scope = 'trip' and member_id = '') or (scope = 'person' and member_id ~ '^[0-9a-f-]{36}$')),
  check ((category = 'custom' and length(trim(custom_label)) > 0) or (category <> 'custom' and custom_label = '')),
  primary key (trip_id,category,custom_label,scope,member_id,currency)
);
-- Same expense read/write boundary as the security baseline: active admin or trip group member.
-- No broader public/anonymous grants. Restrictive policies resist inherited permissive policies.
alter table public.trip_fx_rates enable row level security;
alter table public.trip_category_budgets enable row level security;
revoke all on public.trip_fx_rates, public.trip_category_budgets from public,anon;
grant select,insert,update,delete on public.trip_fx_rates, public.trip_category_budgets to authenticated;
drop policy if exists currency_allow on public.trip_fx_rates;
create policy currency_allow on public.trip_fx_rates for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id) and recorded_by = public.app_current_member_id());
drop policy if exists currency_guard on public.trip_fx_rates;
create policy currency_guard on public.trip_fx_rates as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id) and recorded_by = public.app_current_member_id());
drop policy if exists currency_allow on public.trip_category_budgets;
create policy currency_allow on public.trip_category_budgets for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id) and (scope = 'trip' or exists(select 1 from public.trips t join public.group_members g on g.group_id=t.group_id where t.id=trip_id and g.member_id::text=trip_category_budgets.member_id)));
drop policy if exists currency_guard on public.trip_category_budgets;
create policy currency_guard on public.trip_category_budgets as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id) and (scope = 'trip' or exists(select 1 from public.trips t join public.group_members g on g.group_id=t.group_id where t.id=trip_id and g.member_id::text=trip_category_budgets.member_id)));
-- Compatibility writes from an old client must not leave a stale canonical TWD value.
create or replace function public.currency_sync_legacy_amount() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.amount is distinct from old.amount and new.amount_minor is not distinct from old.amount_minor then
    new.amount_minor := case when new.currency in ('KRW','JPY') then round(new.amount)::bigint
      when new.currency in ('TWD','USD','EUR') then round(new.amount*100)::bigint else null end;
  end if;
  return new;
end $$;
drop trigger if exists currency_legacy_amount on public.trip_expenses;
create trigger currency_legacy_amount before update on public.trip_expenses for each row execute function public.currency_sync_legacy_amount();
-- Direction is implicit in trips.base_currency; prevent old snapshots being reinterpreted.
create or replace function public.currency_guard_base() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.base_currency is distinct from old.base_currency and
    (exists(select 1 from public.trip_fx_rates where trip_id=old.id) or
     exists(select 1 from public.trip_expenses where trip_id=old.id and fx_rate_to_base is not null)) then
    raise exception 'CURRENCY_BASE_LOCKED: reconcile existing rates and snapshots first';
  end if;
  return new;
end $$;
drop trigger if exists currency_base_guard on public.trips;
create trigger currency_base_guard before update on public.trips for each row execute function public.currency_guard_base();
grant select(base_currency),insert(base_currency),update(base_currency) on public.trips to authenticated;
-- In the cumulative Phase 1 layer, FX/budgets are shared financial content too.
do $$ declare t text; op text; expr text; begin
 if to_regprocedure('app_phase1.content_lifecycle_guard()') is not null then
  foreach t in array array['trip_fx_rates','trip_category_budgets'] loop
   execute format('create trigger phase1_lifecycle before insert or update or delete on public.%I for each row execute function app_phase1.content_lifecycle_guard()',t);
   foreach op in array array['INSERT','UPDATE','DELETE'] loop
    expr:=format('public.app_trip_content_writable(trip_id,%L,%L)',t,op);
    execute format('create policy lifecycle_%s on public.%I as restrictive for %s to authenticated %s',lower(op),t,op,
     case when op='INSERT' then 'with check ('||expr||')' when op='UPDATE' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
   end loop;
  end loop;
 end if;
end $$;
