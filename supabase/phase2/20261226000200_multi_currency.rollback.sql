-- LOCAL ONLY. Disable flag first. Export new data before any destructive rollback.
-- Fail closed if dropping columns/tables would lose Phase 2 financial information.
begin;
revoke select(base_currency),insert(base_currency),update(base_currency) on public.trips from authenticated;
do $$ begin
  if exists(select 1 from public.trip_expenses where currency <> 'TWD' or kind <> 'actual' or category <> 'other' or custom_label <> '' or fx_rate_to_base is not null)
    or exists(select 1 from public.trips where base_currency <> 'TWD')
    or exists(select 1 from public.trip_fx_rates) or exists(select 1 from public.trip_category_budgets)
  then raise exception 'CURRENCY_ROLLBACK_REQUIRES_EXPORT: retain schema until owner reconciles Phase 2 data'; end if;
end $$;
drop trigger currency_base_guard on public.trips;
drop function public.currency_guard_base();
drop trigger currency_legacy_amount on public.trip_expenses;
drop function public.currency_sync_legacy_amount();
drop table public.trip_category_budgets;
drop table public.trip_fx_rates;
alter table public.trip_expenses drop constraint currency_snapshot_consistent;
alter table public.trip_expenses drop column currency, drop column amount_minor, drop column fx_rate_to_base, drop column fx_source, drop column fx_recorded_at, drop column kind, drop column category, drop column custom_label;
alter table public.trips drop column base_currency;
commit;
