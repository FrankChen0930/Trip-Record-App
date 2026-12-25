-- Owner-run reversal REOPENS Realtime exposure when RLS is disabled; keep Data API OFF.
-- Only restore after owner risk acceptance; do not run as routine application rollback.
begin;
select p.pubname,p.puballtables,pt.schemaname,pt.tablename
from pg_publication p left join pg_publication_tables pt on pt.pubname=p.pubname
where p.pubname='supabase_realtime' order by pt.schemaname,pt.tablename;
do $$ declare saved record; pub oid; begin
 if current_user<>'postgres' or to_regclass('app_hotfix_realtime_urgent.snapshot') is null then raise exception 'REALTIME_RESTORE_SNAPSHOT_REQUIRED'; end if;
 select * into saved from app_hotfix_realtime_urgent.snapshot;
 if not found then raise exception 'REALTIME_RESTORE_SNAPSHOT_REQUIRED'; end if;
 -- A retained 00400 snapshot fences urgent restore, even after 00400 rollback.
 if to_regclass('app_hotfix_realtime_1_0.publication_restore') is not null then
  if exists(select 1 from app_hotfix_realtime_1_0.publication_restore)
  then raise exception 'REALTIME_00400_SNAPSHOT_ACTIVE'; end if;
 end if;
 select oid into pub from pg_publication where pubname='supabase_realtime';
 if pub is distinct from saved.publication_oid
 or exists(select 1 from pg_publication where oid=pub and puballtables) or exists(select 1 from pg_publication_namespace where pnpubid=pub)
 then raise exception 'REALTIME_PUBLICATION_DRIFT'; end if;
 if pub is null then raise notice 'REALTIME_PUBLICATION_ABSENT'; return; end if;
 if saved.was_published and not exists(select 1 from pg_publication_rel where prpubid=pub and prrelid='public.trip_itinerary'::regclass) then
  alter publication supabase_realtime add table public.trip_itinerary;
 end if;
 if saved.was_published and not exists(select 1 from pg_publication_rel where prpubid=pub and prrelid='public.trip_itinerary'::regclass)
 then raise exception 'REALTIME_RESTORE_POSTCHECK_FAILED'; end if;
end $$;
select p.pubname,p.puballtables,pt.schemaname,pt.tablename
from pg_publication p left join pg_publication_tables pt on pt.pubname=p.pubname
where p.pubname='supabase_realtime' order by pt.schemaname,pt.tablename;
commit;
