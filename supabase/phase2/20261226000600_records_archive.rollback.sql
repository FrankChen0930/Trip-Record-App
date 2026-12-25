-- FAIL CLOSED: retain visits, ratings, audit and transfers. No legacy ACL restoration.
begin;
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('app_set_trip_timezones','app_transition_trip','app_set_activity_participation','app_confirm_day','app_save_visit','app_settle_transfer') loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);
 end loop;
end $$;
create or replace function public.app_trip_writable(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$ select false $$;
create or replace function public.app_trip_content_writable(p_trip uuid,p_kind text,p_op text) returns boolean language sql stable security definer set search_path='' as $$ select false $$;
commit;
