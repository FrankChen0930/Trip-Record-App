-- PROPOSAL ONLY. Never loaded by upgrade manifests or normal tests.
-- Owner review required: this one read RPC runs as the existing guard owner,
-- which must already bypass RLS on the four snapshot tables. No new role/RPC,
-- table, policy, grant to clients or GUC-based authorization cache is introduced.
-- Guard locks, JWT identity, lifecycle, switches and maintenance checks remain.
-- row_security=off fails closed if the approved owner cannot bypass a policy.
-- Only execute the APPLY section after owner approval. The non-default PGlite
-- benchmark parses the two markers and runs both in an in-memory fixture only.
-- BEGIN APPLY
begin;
create or replace function public.app_import_read(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' set row_security=off as $$
declare candidates jsonb; memos jsonb; plans jsonb; items jsonb; places jsonb; records jsonb; begin
 perform app_import.guard(p_trip);
 -- The same RLS predicate, once after the unchanged locking guard. NULL denies.
 if app_import.allowed(p_trip) is distinct from true then
  raise exception 'IMPORT_FORBIDDEN' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into candidates from public.trip_bucket_list c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into memos from public.trip_memos c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into plans from public.trip_plans c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into items from public.trip_itinerary c where trip_id=p_trip;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.title,'address',c.address,'mapIds',coalesce(payload.data->'map_ids','{}'),'officialBranchId',payload.data->'official_branch_id','fields',
  (select jsonb_object_agg(k,jsonb_build_object('value',payload.data->k,'state',coalesce(c.import_field_state->>k,'unknown'),'locked',payload.data->k='""'::jsonb)) from unnest(array['name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags','intent']) k)) order by c.id),'[]') into places from public.trip_bucket_list c
 cross join lateral (select app_import.payload(c) as data offset 0) payload
 where c.trip_id=p_trip;
 select coalesce(jsonb_agg(jsonb_build_object('id',ch.target,'kind',i->>'kind','payload',i->'payload','sources',i->'sources') order by ch.seq),'[]') into records
 from app_import.changes ch join app_import.batches b on b.id=ch.batch
 cross join lateral jsonb_array_elements(b.content->'items') i
 where b.actor=app_import.uid() and b.trip=p_trip and not ch.undone and i->>'client_ref'=ch.ref
 and ch.written_row=case
 when ch.kind in ('candidate','place') then (select to_jsonb(c) from public.trip_bucket_list c where id=ch.target)
 when ch.kind in ('note','guide','checklist') then (select to_jsonb(c) from public.trip_memos c where id=ch.target)
 when ch.kind='plan_draft' then (select to_jsonb(c) from public.trip_plans c where id=ch.target)
 when ch.kind='itinerary' then (select to_jsonb(c) from public.trip_itinerary c where id=ch.target) end;
 return jsonb_build_object('version',md5(jsonb_build_array((select version from public.trips where id=p_trip),candidates,memos,plans,items)::text),'places',places,'records',records);
end $$;
-- The guard already reads/locks these tables under this trusted owner.
-- This deliberately changes ONLY app_import_read's execution context.
do $$
declare trusted_owner name; can_bypass boolean;
begin
 select r.rolname, r.rolsuper or r.rolbypassrls into trusted_owner, can_bypass
 from pg_proc p join pg_roles r on r.oid=p.proowner
 where p.oid='app_import.guard(uuid)'::regprocedure;
 if trusted_owner is null or not can_bypass and exists (
  select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('trips','trip_bucket_list','trip_memos','trip_plans','trip_itinerary')
  and (c.relowner<>(select oid from pg_roles where rolname=trusted_owner) or c.relforcerowsecurity)
 ) then raise exception 'PERF_PROPOSAL_REQUIRES_TRUSTED_TABLE_OWNER'; end if;
 execute format('alter function public.app_import_read(uuid) owner to %I', trusted_owner);
end $$;
-- CREATE OR REPLACE retains the existing ACL. Restate its intended boundary.
revoke all on function public.app_import_read(uuid) from public,anon;
grant execute on function public.app_import_read(uuid) to authenticated,app_import_adapter;
commit;
-- END APPLY

-- BEGIN ROLLBACK
begin;
create or replace function public.app_import_read(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare candidates jsonb; memos jsonb; plans jsonb; items jsonb; places jsonb; records jsonb; begin
 perform app_import.guard(p_trip);
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into candidates from public.trip_bucket_list c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into memos from public.trip_memos c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into plans from public.trip_plans c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into items from public.trip_itinerary c where trip_id=p_trip;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.title,'address',c.address,'mapIds',coalesce(app_import.payload(c)->'map_ids','{}'),'officialBranchId',app_import.payload(c)->'official_branch_id','fields',
  (select jsonb_object_agg(k,jsonb_build_object('value',app_import.payload(c)->k,'state',coalesce(c.import_field_state->>k,'unknown'),'locked',app_import.payload(c)->k='""'::jsonb)) from unnest(array['name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags','intent']) k)) order by c.id),'[]') into places from public.trip_bucket_list c where trip_id=p_trip;
 select coalesce(jsonb_agg(jsonb_build_object('id',ch.target,'kind',i->>'kind','payload',i->'payload','sources',i->'sources') order by ch.seq),'[]') into records
 from app_import.changes ch join app_import.batches b on b.id=ch.batch
 cross join lateral jsonb_array_elements(b.content->'items') i
 where b.actor=app_import.uid() and b.trip=p_trip and not ch.undone and i->>'client_ref'=ch.ref
 and ch.written_row=case
 when ch.kind in ('candidate','place') then (select to_jsonb(c) from public.trip_bucket_list c where id=ch.target)
 when ch.kind in ('note','guide','checklist') then (select to_jsonb(c) from public.trip_memos c where id=ch.target)
 when ch.kind='plan_draft' then (select to_jsonb(c) from public.trip_plans c where id=ch.target)
 when ch.kind='itinerary' then (select to_jsonb(c) from public.trip_itinerary c where id=ch.target) end;
 return jsonb_build_object('version',md5(jsonb_build_array((select version from public.trips where id=p_trip),candidates,memos,plans,items)::text),'places',places,'records',records);
end $$;
alter function public.app_import_read(uuid) reset row_security;
alter function public.app_import_read(uuid) owner to app_import_adapter;
revoke all on function public.app_import_read(uuid) from public,anon;
grant execute on function public.app_import_read(uuid) to authenticated;
commit;
-- END ROLLBACK
