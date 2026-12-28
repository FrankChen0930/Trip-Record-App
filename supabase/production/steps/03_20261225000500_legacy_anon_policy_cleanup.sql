-- Production copy. Source: supabase/hotfix/20261225000500_legacy_anon_policy_cleanup.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Owner-run draft; exact owner-confirmed six-policy inventory only.

do $$ declare t text; begin
 if to_regclass('app_hotfix_1_0.acl_restore') is null or to_regprocedure('public.app_is_active_member()') is null
 then raise exception 'CORE_HOTFIX_REQUIRED'; end if;
 lock table public.trip_expenses,public.trip_itinerary,public.trip_member_ticket_status,public.trip_members,public.trip_photos,public.trips in access exclusive mode;
 foreach t in array array['trip_expenses','trip_itinerary','trip_member_ticket_status','trip_members','trip_photos','trips'] loop
  if not exists(select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t
   and permissive='PERMISSIVE' and roles=array['anon']::name[] and cmd='ALL' and qual='true' and with_check='true')
  then raise exception 'LEGACY_ANON_POLICY_DRIFT: %',t; end if;
 end loop;
 foreach t in array array['trip_expenses','trip_itinerary','trip_member_ticket_status','trip_members','trip_photos','trips'] loop execute format('drop policy %I on public.%I',t,t); end loop;
end $$;
