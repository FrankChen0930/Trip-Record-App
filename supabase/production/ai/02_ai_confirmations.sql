-- Production AI objects. Apply in numeric order; rollback in reverse order.
begin;
do $migration$ begin
 if to_regclass('ai_ops_p4b2.production_v1') is not null then return; end if;
 if to_regnamespace('ai_ops_p4b2') is not null then raise exception 'UNRECOGNIZED_AI_SCHEMA'; end if;
 execute $install$
create schema ai_ops_p4b2;
revoke all on schema ai_ops_p4b2 from public,anon,authenticated;
create table ai_ops_p4b2.confirmations(
 id uuid primary key default gen_random_uuid(), actor uuid not null, member uuid not null,
 trip uuid not null references public.trips(id) on delete cascade, operation text not null check(operation in ('add_candidates','undo_action')),
 request_id text not null, content jsonb not null, body jsonb not null,
 expires_at timestamptz not null default now()+interval '10 minutes', confirmed boolean not null default false,
 result jsonb, effective_operations jsonb, seq bigint generated always as identity unique
);
revoke all on ai_ops_p4b2.confirmations from public,anon,authenticated;
-- Read the same protection predicates as reviewed undo. No private values/identities leave this function.
-- For multi-kind batches, execution compares against reviewed undo and rolls back on any mismatch.
create function public.ai_ops_p4b2_undo_preview(p_trip uuid,p_batch uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b app_import.batches; ch app_import.changes; current_row jsonb; reasons jsonb;
 removable jsonb:='[]'; protected jsonb:='[]'; noop jsonb:='[]'; begin
 perform app_import.guard(p_trip);
 select * into b from app_import.batches where id=p_batch and trip=p_trip and actor=app_import.uid();
 if not found then raise exception 'BATCH_FORBIDDEN' using errcode='42501'; end if;
 for ch in select * from app_import.changes where batch=b.id order by case kind when 'itinerary' then 0 when 'plan_draft' then 2 else 1 end,seq desc loop
  if ch.undone then noop:=noop||to_jsonb(ch.target); continue; end if;
  reasons:='[]'; current_row:=null;
  if ch.kind in ('candidate','place') then
   select to_jsonb(c) into current_row from public.trip_bucket_list c where id=ch.target and trip_id=p_trip;
   if exists(select 1 from public.candidate_votes where candidate_id=ch.target) then reasons:=reasons||'"voted"'::jsonb; end if;
   if exists(select 1 from public.candidate_list_items where candidate_id=ch.target) then reasons:=reasons||'"listed"'::jsonb; end if;
   if exists(select 1 from public.candidate_private_notes where candidate_id=ch.target and member_id<>public.app_current_member_id()) then reasons:=reasons||'"private_notes_by_others"'::jsonb; end if;
   if ch.before_row is null and exists(select 1 from public.candidate_private_notes where candidate_id=ch.target and member_id=public.app_current_member_id() and (coalesce(btrim(note),'')<>'' or coalesce(btrim(source_url),'')<>'')) then reasons:=reasons||'"own_private_note"'::jsonb; end if;
   if exists(select 1 from public.trip_memos where import_data->>'candidate_id'=ch.target::text and not removable ? id::text) then reasons:=reasons||'"referenced_note"'::jsonb; end if;
   if exists(select 1 from public.trip_itinerary where candidate_id=ch.target and not removable ? id::text) then reasons:=reasons||'"placed"'::jsonb; end if;
  elsif ch.kind='plan_draft' then
   select to_jsonb(c) into current_row from public.trip_plans c where id=ch.target and trip_id=p_trip;
   if exists(select 1 from public.trips where active_plan_id=ch.target) or exists(select 1 from public.trip_itinerary where plan_id=ch.target and not removable ? id::text) or exists(select 1 from public.trip_plan_snapshots where plan_id=ch.target) then reasons:=reasons||'"referenced_plan"'::jsonb; end if;
  elsif ch.kind='itinerary' then
   select to_jsonb(c) into current_row from public.trip_itinerary c where id=ch.target and trip_id=p_trip;
   if exists(select 1 from public.trip_member_ticket_status where itinerary_id=ch.target) then reasons:=reasons||'"referenced_ticket_status"'::jsonb; end if;
   if exists(select 1 from public.activity_participation where itinerary_id=ch.target) or exists(select 1 from public.actual_visits where itinerary_id=ch.target) then reasons:=reasons||'"referenced_itinerary"'::jsonb; end if;
   if exists(select 1 from public.trips where active_plan_id=(current_row->>'plan_id')::uuid) then reasons:=reasons||'"active_plan"'::jsonb; end if;
  else select to_jsonb(c) into current_row from public.trip_memos c where id=ch.target and trip_id=p_trip;
  end if;
  if not app_import.unchanged(current_row,ch.written_row) then reasons:=reasons||'"edited_later"'::jsonb; end if;
  if reasons<>'[]' then protected:=protected||jsonb_build_array(jsonb_build_object('id',ch.target,'reasons',reasons));
  else removable:=removable||to_jsonb(ch.target); end if;
 end loop;
 return jsonb_build_object('undoableIds',removable,'protectedRows',protected,'noopIds',noop,'fieldRestores','[]'::jsonb);
end $$;
create function public.ai_ops_p4b2_confirmation(p_trip uuid,p_action text,p_id uuid default null,p_body jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ai_ops_p4b2.confirmations; v jsonb; r jsonb; begin
 perform app_import.guard(p_trip);
 if p_id is not null then perform public.ai_connect_assert_proposal(p_id,p_trip);end if;
 if p_action='prepare' then
  if octet_length(p_body::text)>4194304 or p_body->>'operation' not in ('add_candidates','undo_action')
   or length(p_body->>'requestId') not between 1 and 128 or jsonb_typeof(p_body->'content') is distinct from 'object'
   or p_body->>'version' is distinct from public.app_import_read(p_trip)->>'version'
   or p_body#>>'{content,operation}' is distinct from p_body->>'operation'
   or p_body#>>'{content,scope,tripId}' is distinct from p_trip::text
   or p_body#>>'{content,scope,requestId}' is distinct from p_body->>'requestId'
   or p_body#>>'{content,scope,expectedVersion}' is distinct from p_body->>'version'
   or p_body->'identity' is distinct from (p_body->'content' #- '{scope,expectedVersion}') then raise exception 'INVALID_CONFIRMATION'; end if;
  if p_body->>'operation'='add_candidates' then
   v:=public.app_import_preview(p_trip,p_body#>>'{preview,hash}');
   if v is distinct from p_body->'preview' or v#>>'{request,request_id}' is distinct from p_body->>'requestId'
    or jsonb_typeof(p_body->'selection') is distinct from 'array'
    or p_body->'selection' is distinct from p_body#>'{content,selectedRefs}'
    or jsonb_typeof(p_body#>'{content,candidates}') is distinct from 'array'
    or jsonb_array_length(v#>'{request,items}')<>jsonb_array_length(p_body#>'{content,candidates}')
    or exists(select 1 from jsonb_array_elements(v#>'{request,items}') i where not exists(
     select 1 from jsonb_array_elements(p_body#>'{content,candidates}') candidate_item where candidate_item->>'clientRef'=i->>'client_ref'
      and i->'payload'=jsonb_build_object('name_zh',candidate_item->'name','category',candidate_item->'category')||case when candidate_item ? 'mapIds' then jsonb_build_object('map_ids',candidate_item->'mapIds') else '{}'::jsonb end))
    or exists(select 1 from jsonb_array_elements(v#>'{request,items}') i where i->>'kind' is distinct from 'candidate')
    or exists(select 1 from jsonb_array_elements_text(p_body->'selection') s where not exists(select 1 from jsonb_array_elements(v#>'{request,items}') i where i->>'client_ref'=s)) then raise exception 'INVALID_CONFIRMATION'; end if;
  else
   r:=public.app_import_history(p_trip);
   select value into r from jsonb_array_elements(r) where value->>'batchId'=p_body->>'batchId';
   if p_body#>>'{content,batchId}' is distinct from p_body->>'batchId' or p_body#>>'{content,receiptId}' is distinct from p_body->>'receiptId'
    or r is null or r is distinct from p_body->'receipt' or p_body->>'receiptId' is distinct from p_body->>'batchId'
    or public.ai_ops_p4b2_undo_preview(p_trip,(p_body->>'batchId')::uuid) is distinct from p_body->'undo' then raise exception 'INVALID_CONFIRMATION'; end if;
  end if;
  select * into c from ai_ops_p4b2.confirmations where actor=app_import.uid() and trip=p_trip and request_id=p_body->>'requestId' order by (result is not null) desc,seq desc limit 1 for update;
  if found then
   if c.member is distinct from public.app_current_member_id() then raise exception 'CONFIRMATION_REQUIRED'; end if;
   if c.content is distinct from p_body->'identity' or c.operation is distinct from p_body->>'operation' then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT'; end if;
   if c.result is null and (c.body is distinct from p_body or c.expires_at<=now()) then
    -- Never let an old UI event confirm a refreshed body under the same ID.
    update ai_ops_p4b2.confirmations set expires_at=least(expires_at,now()),confirmed=false where actor=c.actor and trip=c.trip and request_id=c.request_id and result is null;
    insert into ai_ops_p4b2.confirmations(actor,member,trip,operation,request_id,content,body)
     values(app_import.uid(),public.app_current_member_id(),p_trip,p_body->>'operation',p_body->>'requestId',p_body->'identity',p_body) returning * into c;
   end if;
  else
   insert into ai_ops_p4b2.confirmations(actor,member,trip,operation,request_id,content,body)
    values(app_import.uid(),public.app_current_member_id(),p_trip,p_body->>'operation',p_body->>'requestId',p_body->'identity',p_body) returning * into c;
  end if;
 elsif p_action in ('read','confirm') then
  select * into c from ai_ops_p4b2.confirmations where id=p_id and actor=app_import.uid() and member=public.app_current_member_id() and trip=p_trip for update;
  if not found then raise exception 'CONFIRMATION_REQUIRED'; end if;
  if p_action='confirm' and c.result is null then
   if c.expires_at<=now() or c.body->>'version' is distinct from public.app_import_read(p_trip)->>'version' then raise exception 'RECONFIRM_REQUIRED'; end if;
   if c.operation='undo_action' and public.ai_ops_p4b2_undo_preview(p_trip,(c.body->>'batchId')::uuid) is distinct from c.body->'undo' then raise exception 'RECONFIRM_REQUIRED'; end if;
   if c.operation='add_candidates' then
    -- Derive the complete add-only set from the saved preview, never caller operations.
    -- DUPLICATE selections are confirmed but must not produce writes.
    v:=c.body->'preview';
    select coalesce(jsonb_agg(jsonb_build_object('clientRef',i#>>'{item,client_ref}',
     'kind','candidate','action','add','payload',i#>'{item,payload}',
     'sources',i#>'{item,sources}') order by i#>>'{item,client_ref}'),'[]'::jsonb) into r
    from jsonb_array_elements(v->'items') i
    where (c.body->'selection') ? (i#>>'{item,client_ref}')
     and (v->'confirmableRefs') ? (i#>>'{item,client_ref}')
     and i->>'classification' is distinct from 'DUPLICATE';
   end if;
   update ai_ops_p4b2.confirmations set confirmed=true,effective_operations=r where id=c.id returning * into c;
  end if;
 else raise exception 'INVALID_CONFIRMATION_ACTION'; end if;
 return to_jsonb(c)-'actor'-'member';
end $$;
create function public.ai_ops_p4b2_execute(p_trip uuid,p_id uuid,p_input jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ai_ops_p4b2.confirmations; r jsonb; v jsonb; begin
 perform app_import.guard(p_trip);
 if p_id is not null then perform public.ai_connect_assert_proposal(p_id,p_trip);end if;
 select * into c from ai_ops_p4b2.confirmations where id=p_id and actor=app_import.uid() and member=public.app_current_member_id() and trip=p_trip for update;
 if not found or not c.confirmed then raise exception 'CONFIRMATION_REQUIRED'; end if;
 if c.operation='add_candidates' then
  if p_input->'preview' is distinct from c.body->'preview' then raise exception 'CONFIRMATION_SCOPE_CHANGED'; end if;
  if jsonb_typeof(p_input->'operations') is distinct from 'array' or c.effective_operations is null then raise exception 'CONFIRMATION_SCOPE_CHANGED'; end if;
  if exists(select 1 from jsonb_array_elements(p_input->'operations') op where not (c.body->'selection') ? (op->>'clientRef') or op->>'kind' is distinct from 'candidate' or op->>'action' is distinct from 'add' or op->'payload' ? 'place_ref') then raise exception 'CONFIRMATION_SCOPE_CHANGED'; end if;
  -- Sorting ignores order only; exact array comparison preserves multiplicity and all fields.
  select coalesce(jsonb_agg(op order by op->>'clientRef'),'[]'::jsonb) into v
   from jsonb_array_elements(p_input->'operations') op;
  if v is distinct from c.effective_operations then raise exception 'CONFIRMATION_SCOPE_CHANGED'; end if;
 end if;
 if c.result is not null then return jsonb_build_object('result',c.result,'replayed',true); end if;
 if c.expires_at<=now() or c.body->>'version' is distinct from public.app_import_read(p_trip)->>'version' then raise exception 'RECONFIRM_REQUIRED'; end if;
 if c.operation='add_candidates' then
  r:=public.app_import_apply(p_trip,p_input);
  if jsonb_array_length(r->'updatedIds')<>0 then raise exception 'CANDIDATE_UPDATE_UNSUPPORTED'; end if;
 else
  select receipt into r from app_import.batches where id=(c.body->>'batchId')::uuid and actor=app_import.uid() and trip=p_trip;
  if r is distinct from c.body->'receipt' then raise exception 'RECONFIRM_REQUIRED'; end if;
  v:=public.ai_ops_p4b2_undo_preview(p_trip,(c.body->>'batchId')::uuid);
  if v is distinct from c.body->'undo' then raise exception 'RECONFIRM_REQUIRED'; end if;
  r:=public.app_import_undo(p_trip,(c.body->>'batchId')::uuid);
  if r is distinct from v then raise exception 'UNDO_PREVIEW_CHANGED'; end if;
 end if;
 update ai_ops_p4b2.confirmations set result=r where id=c.id;
 return jsonb_build_object('result',r,'replayed',false);
end $$;
revoke all on function public.ai_ops_p4b2_undo_preview(uuid,uuid),public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb),public.ai_ops_p4b2_execute(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_ops_p4b2_undo_preview(uuid,uuid),public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb),public.ai_ops_p4b2_execute(uuid,uuid,jsonb) to authenticated;

create role ai_ops_confirmation_writer nologin nosuperuser nobypassrls noinherit;
do $$ begin
 if exists(select 1 from pg_roles where rolname='app_import_adapter' and (rolsuper or rolbypassrls or rolcanlogin))
 or exists(select 1 from pg_auth_members where member='app_import_adapter'::regrole)
 or exists(select 1 from pg_class where relnamespace='public'::regnamespace and relowner='app_import_adapter'::regrole)
 then raise exception 'UNSAFE_IMPORT_ADAPTER'; end if;
end $$;
grant app_import_adapter to ai_ops_confirmation_writer with inherit true, set false;
grant ai_ops_confirmation_writer to current_user with inherit true, set true;
grant usage on schema public,ai_ops_p4b2 to ai_ops_confirmation_writer;
grant select,insert,update on ai_ops_p4b2.confirmations to ai_ops_confirmation_writer;
grant usage,select on all sequences in schema ai_ops_p4b2 to ai_ops_confirmation_writer;
grant execute on function public.ai_connect_assert_proposal(uuid,uuid) to ai_ops_confirmation_writer;
grant create on schema public to ai_ops_confirmation_writer;
alter function public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb) owner to ai_ops_confirmation_writer;
alter function public.ai_ops_p4b2_execute(uuid,uuid,jsonb) owner to ai_ops_confirmation_writer;
alter function public.ai_ops_p4b2_undo_preview(uuid,uuid) owner to ai_ops_confirmation_writer;
revoke create on schema public from ai_ops_confirmation_writer;
create table ai_ops_p4b2.production_v1(version integer primary key check(version=1));
insert into ai_ops_p4b2.production_v1 values(1);
revoke all on ai_ops_p4b2.production_v1 from public,anon,authenticated;
$install$;
end $migration$;
commit;
