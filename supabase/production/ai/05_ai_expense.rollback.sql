-- Disable writes and back up ai_create first. Business expenses/dates are preserved.
begin;
do $rollback$ begin
 if to_regclass('ai_create.stage2_baseline') is null then return;end if;
 execute $remove$
alter table ai_connect.grants no force row level security;
update ai_connect.grants set revoked_at=coalesce(revoked_at,now()),operations=array_remove(operations,'add_expense')||case when cardinality(array_remove(operations,'add_expense'))=0 then array['list_trips']::text[] else '{}'::text[] end where 'add_expense'=any(operations);
alter table ai_connect.grants force row level security;
alter table ai_create.proposals no force row level security;
delete from ai_create.proposals where operation='add_expense';
alter table ai_create.proposals force row level security;
alter table ai_create.proposals drop constraint proposals_operation_check;
alter table ai_create.proposals add constraint proposals_operation_check check(operation in ('create_trip','add_flight','add_lodging'));
alter table ai_connect.grants drop constraint ai_create_operations;
alter table ai_connect.grants add constraint ai_create_operations check(cardinality(operations) between 1 and 12 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging']::text[]);
drop function public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid,jsonb);
do $$ declare f record;begin
 for f in select * from ai_create.stage2_baseline loop
  execute f.definition;
  execute format('grant create on schema %I to %I',case when f.signature like 'ai_create.%' then 'ai_create' else 'public' end,f.owner);
  execute format('alter function %s owner to %I',f.signature,f.owner);
  execute format('revoke create on schema %I from %I',case when f.signature like 'ai_create.%' then 'ai_create' else 'public' end,f.owner);
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  if f.signature like 'public.%' or f.signature like 'ai_create_proposal(%' then execute format('grant execute on function %s to authenticated',f.signature);end if;
 end loop;
end $$;
drop policy ai_create_expense on public.trip_expenses;
drop policy ai_create_expense_read on public.trip_expenses;
revoke insert,select on public.trip_expenses from ai_create_writer;
revoke insert(trip_id,item_name,amount,currency,amount_minor,payer,participants,split_type,split_details,is_transfer,kind,category,created_by,expense_date),select(id) on public.trip_expenses from ai_create_writer;
revoke execute on function public.app_trip_writable(uuid),public.app_list_trip_participants(uuid) from ai_create_writer;
drop trigger ai_create_request_guard on ai_create.proposals;
drop trigger ai_create_request_guard on ai_connect.proposals;
drop function ai_create.request_guard();
drop function public.ai_connect_find_proposal(uuid,uuid,text,jsonb);
drop policy ai_create_proposal_read on ai_connect.proposals;
revoke select on ai_connect.proposals,ai_ops_p4b2.confirmations,ai_ops_p4b3.confirmations from ai_create_writer;
revoke usage on schema ai_ops_p4b2,ai_ops_p4b3 from ai_create_writer;
drop function public.ai_connect_proposals_supported();
revoke select(enabled) on app_import.state from ai_create_writer;
drop table ai_create.stage2_baseline;
notify pgrst,'reload schema';
$remove$;
end $rollback$;
commit;
