-- Disable AI flags and back up AI schemas first. Preserve business rows and ledger.
begin;
do $rollback$ begin
 if to_regnamespace('ai_ops_p4b2') is null then return; end if;
 execute $remove$
drop function public.ai_ops_p4b2_execute(uuid,uuid,jsonb);
drop function public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb);
drop function public.ai_ops_p4b2_undo_preview(uuid,uuid);
drop table ai_ops_p4b2.confirmations;
drop table ai_ops_p4b2.production_v1;
drop schema ai_ops_p4b2;
drop owned by ai_ops_confirmation_writer;
drop role ai_ops_confirmation_writer;
$remove$;
end $rollback$;
commit;
