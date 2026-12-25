-- Fail closed: retain tombstones, expiry and read fences. Never resurrect or purge data.
-- Reapply forward SQL to resume. Export/reconcile before removing retained schema.
begin;
update app_recycle.state set enabled=false;
revoke all on function public.app_recycle_write(text,uuid,text,integer),public.app_recycle_list(uuid),public.app_restore_plan_snapshot(uuid,uuid,integer) from public,anon,authenticated;
commit;
