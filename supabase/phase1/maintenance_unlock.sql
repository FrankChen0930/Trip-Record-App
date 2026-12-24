-- OWNER-RUN ONLY after review. Not an automatic rollback step.
-- Reapply Phase1 FIRST: hotfix-only semantics cannot safely preserve revocations/private trips.
begin;
do $$ declare p record; begin
 if not exists(select 1 from app_phase1.state where active) then raise exception 'REAPPLY_PHASE1_REQUIRED'; end if;
 if to_regclass('app_phase1.maintenance_grants') is null then raise exception 'MAINTENANCE_LOCK_REQUIRED'; end if;
 -- Saved sequence statements preserve USAGE/SELECT/UPDATE and grant options;
 -- absent privileges are never synthesized.
 for p in select statement from app_phase1.maintenance_grants loop execute p.statement; end loop;
 for p in select tablename from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock' loop
  execute format('drop policy phase1_maintenance_lock on public.%I',p.tablename);
 end loop;
 delete from app_phase1.maintenance_grants;
end $$;
-- Anon stays revoked; media restrictive fences remain. Suspended/archived rows
-- are retained and denied by reinstalled Phase1 app_is_active_member().
commit;
