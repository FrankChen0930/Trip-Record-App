-- Production copy. Source: supabase/hotfix/realtime_drop_trip_itinerary_only.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Urgent owner-run exposure fix, BEFORE 00100. No application row access.
-- Removes ONLY public.trip_itinerary; Data API OFF does not stop hostile Realtime subscribers.

select p.pubname,p.puballtables,pt.schemaname,pt.tablename
from pg_publication p left join pg_publication_tables pt on pt.pubname=p.pubname
where p.pubname='supabase_realtime' order by pt.schemaname,pt.tablename;
create schema if not exists app_hotfix_realtime_urgent authorization postgres;
revoke all on schema app_hotfix_realtime_urgent from public,anon,authenticated;
create table if not exists app_hotfix_realtime_urgent.snapshot(singleton boolean primary key check(singleton), publication_oid oid, was_published boolean not null);
revoke all on app_hotfix_realtime_urgent.snapshot from public,anon,authenticated;
do $$ declare pub oid; saved record; begin
 if current_user<>'postgres' then raise exception 'REALTIME_OWNER_REQUIRED'; end if;
 select oid into pub from pg_publication where pubname='supabase_realtime';
 if exists(select 1 from pg_publication where oid=pub and puballtables) or exists(select 1 from pg_publication_namespace where pnpubid=pub)
 then raise exception 'REALTIME_PUBLICATION_SCOPE_REVIEW_REQUIRED'; end if;
 if not exists(select 1 from app_hotfix_realtime_urgent.snapshot) then
  insert into app_hotfix_realtime_urgent.snapshot values(true,pub,exists(select 1 from pg_publication_rel where prpubid=pub and prrelid='public.trip_itinerary'::regclass));
 end if;
 select * into strict saved from app_hotfix_realtime_urgent.snapshot;
 if saved.publication_oid is distinct from pub then raise exception 'REALTIME_PUBLICATION_DRIFT'; end if;
 if pub is null then raise notice 'REALTIME_PUBLICATION_ABSENT'; return; end if;
 if not exists(select 1 from pg_publication_rel where prpubid=pub and prrelid='public.trip_itinerary'::regclass)
 then raise notice 'REALTIME_ALREADY_UNPUBLISHED'; end if;
 if exists(select 1 from pg_publication_rel where prpubid=pub and prrelid='public.trip_itinerary'::regclass) then
  alter publication supabase_realtime drop table public.trip_itinerary;
 end if;
 if exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='trip_itinerary')
 then raise exception 'REALTIME_DROP_POSTCHECK_FAILED'; end if;
end $$;
select p.pubname,p.puballtables,pt.schemaname,pt.tablename
from pg_publication p left join pg_publication_tables pt on pt.pubname=p.pubname
where p.pubname='supabase_realtime' order by pt.schemaname,pt.tablename;
