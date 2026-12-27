-- TEST ONLY. Removes only this experiment's new objects, preserving import receipts/business data.
begin;
drop function public.ai_ops_p4b2_execute(uuid,uuid,jsonb);
drop function public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb);
drop function public.ai_ops_p4b2_undo_preview(uuid,uuid);
drop table ai_ops_p4b2.confirmations;
drop schema ai_ops_p4b2;
commit;
