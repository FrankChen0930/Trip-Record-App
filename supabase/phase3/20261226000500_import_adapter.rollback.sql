-- Fail closed rollback: preserve imported business rows, ledger and source evidence.
-- Deliberately does not re-enable the older prototype RPCs or destroy metadata.
begin;
update app_import.state set enabled=false;
revoke execute on function public.app_import_access(uuid),public.app_import_read(uuid),public.app_import_prepare(uuid,jsonb),public.app_import_preview(uuid,text),public.app_import_history(uuid),public.app_import_apply(uuid,jsonb),public.app_import_undo(uuid,uuid) from authenticated;
commit;
