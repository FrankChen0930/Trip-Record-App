-- OPTIONAL OWNER-RUN DRAFT. NOT APPLIED. Restores only originally published targets.
-- Reintroduces DELETE metadata exposure: Data API OFF, PENDING OWNER RISK ACCEPTANCE.
-- Run BEFORE core hotfix rollback; preserve private snapshot for idempotent reruns.
begin;
do $$
declare saved record; pub oid; target text;
begin
 if current_user <> 'postgres' or to_regclass('app_hotfix_realtime_1_0.publication_restore') is null
 then raise exception 'REALTIME_RESTORE_SNAPSHOT_REQUIRED'; end if;
 select * into strict saved from app_hotfix_realtime_1_0.publication_restore;
 select oid into pub from pg_catalog.pg_publication where pubname='supabase_realtime';
 if saved.publication_oid is distinct from pub then raise exception 'REALTIME_PUBLICATION_DRIFT'; end if;
 if pub is null then raise notice 'REALTIME_PUBLICATION_ABSENT'; return; end if;
 if exists(select 1 from pg_catalog.pg_publication where oid=pub and puballtables)
 or exists(select 1 from pg_catalog.pg_publication_namespace where pnpubid=pub)
 then raise exception 'REALTIME_PUBLICATION_SCOPE_REVIEW_REQUIRED'; end if;
 foreach target in array saved.tables loop
   if to_regclass(format('public.%I',target)) is null then raise exception 'REALTIME_TABLE_DRIFT'; end if;
   if not exists(select 1 from pg_catalog.pg_publication_tables
     where pubname='supabase_realtime' and schemaname='public' and tablename=target) then
     execute format('alter publication supabase_realtime add table public.%I',target);
   end if;
 end loop;
end $$;
commit;
