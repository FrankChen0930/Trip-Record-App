-- OPTIONAL OWNER-RUN DRAFT. NOT APPLIED. Data API OFF; review preflight first.
-- Hotfix C: remove all 13 application tables; leave unrelated publication entries intact.
-- Owner confirmed 2026-12-25: only public.trip_itinerary published; no all-table/schema scope.
-- Snapshot actual membership (possibly already removed by urgent script); never infer restoration.
-- Refuses FOR ALL TABLES/schema publications; do not broaden this script to force success.
begin;
do $$ begin
 if current_user <> 'postgres' or to_regnamespace('app_hotfix_1_0') is null
 then raise exception 'REALTIME_CORE_HOTFIX_OWNER_REQUIRED'; end if;
end $$;
-- Independent metadata schema: core rollback drops app_hotfix_1_0 without CASCADE.
create schema if not exists app_hotfix_realtime_1_0 authorization postgres;
revoke all on schema app_hotfix_realtime_1_0 from public,anon,authenticated;
create table if not exists app_hotfix_realtime_1_0.publication_restore (
 singleton boolean primary key default true check(singleton), publication_oid oid,
 tables text[] not null
);
revoke all on app_hotfix_realtime_1_0.publication_restore from public,anon,authenticated;
do $$
declare pub oid; saved record; target text;
 targets constant text[] := array['groups','group_members','trip_members','trips','trip_itinerary',
 'trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list',
 'trip_memos','trip_journals','wish_places'];
begin
 select oid into pub from pg_catalog.pg_publication where pubname='supabase_realtime';
 if exists(select 1 from pg_catalog.pg_publication where oid=pub and puballtables)
 or exists(select 1 from pg_catalog.pg_publication_namespace where pnpubid=pub)
 then raise exception 'REALTIME_PUBLICATION_SCOPE_REVIEW_REQUIRED'; end if;
 if not exists(select 1 from app_hotfix_realtime_1_0.publication_restore) then
   insert into app_hotfix_realtime_1_0.publication_restore(singleton,publication_oid,tables)
   select true,pub,coalesce(array_agg(tablename::text order by tablename),array[]::text[])
   from pg_catalog.pg_publication_tables
   where pubname='supabase_realtime' and schemaname='public' and tablename=any(targets);
 end if;
 select * into strict saved from app_hotfix_realtime_1_0.publication_restore;
 if saved.publication_oid is distinct from pub then raise exception 'REALTIME_PUBLICATION_DRIFT'; end if;
 if pub is null then raise notice 'REALTIME_PUBLICATION_ABSENT'; return; end if;
 for target in select tablename from pg_catalog.pg_publication_tables
 where pubname='supabase_realtime' and schemaname='public' and tablename=any(targets) loop
   execute format('alter publication supabase_realtime drop table public.%I',target);
 end loop;
end $$;
commit;
