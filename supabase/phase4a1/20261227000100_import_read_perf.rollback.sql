-- OPT-IN disposable layer p only. No owner, ACL, RLS or helper changes.
begin;
do $check$ begin
 if not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner
 where p.oid='public.app_import_read(uuid)'::regprocedure and r.rolname='app_import_adapter'
 and not r.rolsuper and not r.rolbypassrls and p.prosecdef
 and p.proconfig=array['search_path=""']::text[] and md5(p.prosrc)='e47f7a2468fab08224dcfaf302bad3af') then
 raise exception 'PHASE4A1_FUNCTION_DRIFT'; end if;
end $check$;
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
commit;
