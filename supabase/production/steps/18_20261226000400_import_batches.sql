-- Production copy. Source: supabase/phase3/20261226000400_import_batches.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT / LOCAL ONLY — NOT integration tested. Do not deploy.
-- Requires hotfix baseline THEN phase1 membership helpers. Production trips/members
-- are DIFF fingerprints; reconciliation required (docs/database/SCHEMA.md).
-- Deliberately supports ONLY actor-owned trip_memos note/guide/checklist adds and blank
-- content fills are disabled pending field-state metadata. No arbitrary table/SQL; all other kinds fail closed. Full contract
-- validation and plan approval belong to ImportService, not a second SQL validator.
-- SECURITY DEFINER under a NOLOGIN, NOBYPASSRLS role that inherits authenticated.
-- Only ledger DML is elevated. Target table grants AND authenticated RLS still apply.
-- auth.uid() and app_current_member_id() continue to resolve the caller, never this role.

create role app_import_writer nologin nosuperuser nobypassrls;
-- Real Supabase: postgres is NOT a superuser. PG16+ gives the creator ADMIN only, so
-- take membership explicitly; without it ALTER OWNER fails and later REVOKEs are no-ops.
grant app_import_writer to current_user with inherit true, set true;
grant authenticated to app_import_writer;
-- auth usage is inherited from authenticated; postgres cannot re-grant it on Supabase.
grant usage on schema public to app_import_writer;
create table public.import_batches (
 id uuid primary key default gen_random_uuid(), actor uuid not null default auth.uid(),
 target uuid not null references public.trips(id), request_id text not null,
 content jsonb not null, last_plan text not null default '', applied_plans text[] not null default '{}', receipt jsonb not null default '{}', created_at timestamptz not null default now(),
 unique(actor,target,request_id)
);
create table public.import_batch_items (
 batch_id uuid not null references public.import_batches(id) on delete cascade,
 client_ref text not null, target_id uuid not null, before_row jsonb, written_row jsonb not null,
 undone boolean not null default false, primary key(batch_id,client_ref)
);
alter table public.import_batches enable row level security;
alter table public.import_batch_items enable row level security;
create policy import_batches_own on public.import_batches for all to authenticated
 using(actor=auth.uid() and public.app_trip_role(target) in ('organizer','participant'))
 with check(actor=auth.uid() and public.app_trip_role(target) in ('organizer','participant'));
create policy import_items_own on public.import_batch_items for all to authenticated
 using(exists(select 1 from public.import_batches b where b.id=batch_id))
 with check(exists(select 1 from public.import_batches b where b.id=batch_id));
revoke all on public.import_batches,public.import_batch_items from public,anon,authenticated;
grant select on public.import_batches,public.import_batch_items to authenticated;
grant select,insert,update on public.import_batches,public.import_batch_items to app_import_writer;

-- One call = one transaction, including concurrent retry serialization. JSONB
-- equality binds the complete operation content; clients cannot choose the actor.
create function public.app_apply_import(p_trip uuid,p_request text,p_operations jsonb,p_selection text[] default null,p_plan text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.import_batches; op jsonb; prior public.trip_memos; written public.trip_memos;
 ids jsonb := '[]'; refs text[] := '{}'; pending jsonb := '[]'; selected text[]; plan text:=coalesce(p_plan,'direct');
begin
 if auth.uid() is null or public.app_current_member_id() is null or not public.app_is_active_member() or public.app_trip_role(p_trip) not in ('organizer','participant') then raise exception 'PARTICIPANT_REQUIRED' using errcode='42501'; end if;
 if p_operations is null or p_request is null or length(plan) not between 1 and 200 then raise exception 'INVALID_INPUT'; end if;
 if jsonb_typeof(p_operations)<>'array' or jsonb_array_length(p_operations)>500 or octet_length(p_operations::text)>1048576 or length(p_request) not between 1 and 200 then raise exception 'INVALID_INPUT'; end if;
 -- Lock covers absent receipts as well; uniqueness is the final duplicate guard.
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_trip::text||p_request,0));
 select * into b from public.import_batches where actor=auth.uid() and target=p_trip and request_id=p_request for update;
 if found then
   if b.content is distinct from p_operations then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT'; end if;
   if plan=b.last_plan or plan=any(b.applied_plans) then return b.receipt; end if;
   ids:=coalesce(b.receipt->'target_ids','[]');
 else
 insert into public.import_batches(target,request_id,content) values(p_trip,p_request,p_operations) returning * into b;
 end if;
 selected:=coalesce(p_selection,array(select value->>'client_ref' from jsonb_array_elements(p_operations)));
 if exists(select 1 from unnest(selected) ref where ref is null or not exists(select 1 from jsonb_array_elements(p_operations) o where o->>'client_ref'=ref)) or (p_selection is not null and cardinality(selected)<>(select count(distinct ref) from unnest(selected) ref)) then raise exception 'INVALID_SELECTION'; end if;
 for op in select value from jsonb_array_elements(p_operations) loop
  if jsonb_typeof(op)<>'object' or coalesce(op->>'kind','') not in ('note','guide','checklist') or coalesce(op->>'action','') not in ('add','fill') or coalesce(op->>'client_ref','')='' or (op->>'client_ref')=any(refs) or exists(select 1 from jsonb_object_keys(op) k where k not in ('kind','action','client_ref','id','title','text','sources','expected')) then raise exception 'UNSUPPORTED_OPERATION'; end if;
  refs:=array_append(refs,op->>'client_ref'); prior:=null;
  -- Committed item snapshots survive every plan and undo. Never apply one twice.
  if exists(select 1 from public.import_batch_items where batch_id=b.id and client_ref=op->>'client_ref') then continue; end if;
  if not ((op->>'client_ref')=any(selected)) then pending:=pending||jsonb_build_array(op->>'client_ref'); continue; end if;
  if op->>'action'='add' then
   insert into public.trip_memos(trip_id,member_id,title,content,type,is_checked)
   values(p_trip,public.app_current_member_id(),op->>'title',coalesce(op->>'text',''),'text',false) returning * into written;
  else
   raise exception 'FIELD_STATE_UNVERIFIED_FILL_DISABLED';

  end if;
  insert into public.import_batch_items(batch_id,client_ref,target_id,before_row,written_row)
  values(b.id,op->>'client_ref',written.id,case when prior.id is null then null else to_jsonb(prior) end,to_jsonb(written));
  ids:=ids||jsonb_build_array(written.id);
 end loop;
 update public.import_batches set last_plan=plan,applied_plans=case when jsonb_array_length(ids)>coalesce((b.receipt->>'applied_count')::integer,0) then array_append(applied_plans,plan) else applied_plans end,receipt=jsonb_build_object('batch_id',b.id,'target_ids',ids,'applied_count',jsonb_array_length(ids),'pending_refs',pending) where id=b.id returning * into b;
 return b.receipt;
end $$;
create function public.app_undo_import(p_batch uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.import_batches; item public.import_batch_items; current_row public.trip_memos; undone jsonb:='[]'; protected jsonb:='[]';
begin
 select * into b from public.import_batches where id=p_batch and actor=auth.uid() and public.app_is_active_member() and public.app_current_member_id() is not null and public.app_trip_role(target) in ('organizer','participant') for update;
 if not found then raise exception 'BATCH_FORBIDDEN' using errcode='42501'; end if;
 for item in select * from public.import_batch_items where batch_id=b.id for update loop
  if item.undone then continue; end if;
  select * into current_row from public.trip_memos where id=item.target_id and trip_id=b.target and member_id=public.app_current_member_id() for update;
  if not found or to_jsonb(current_row) is distinct from item.written_row then protected:=protected||jsonb_build_array(item.target_id); continue; end if;
  if item.before_row is null then delete from public.trip_memos where id=item.target_id;
  else update public.trip_memos set content=item.before_row->>'content' where id=item.target_id; end if;
  update public.import_batch_items set undone=true where batch_id=b.id and client_ref=item.client_ref;
  undone:=undone||jsonb_build_array(item.target_id);
 end loop;
 return jsonb_build_object('undone',undone,'not_undone',protected);
end $$;
-- A new owner needs CREATE on the schema only while ownership is transferred.
grant create on schema public to app_import_writer;
alter function public.app_apply_import(uuid,text,jsonb,text[],text) owner to app_import_writer;
alter function public.app_undo_import(uuid) owner to app_import_writer;
revoke create on schema public from app_import_writer;
revoke all on function public.app_apply_import(uuid,text,jsonb,text[],text),public.app_undo_import(uuid) from public,anon;
grant execute on function public.app_apply_import(uuid,text,jsonb,text[],text),public.app_undo_import(uuid) to authenticated;
