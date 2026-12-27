-- OPT-IN disposable p only. Never add to startup/upgrade manifests.
begin;
do $check$ begin
 if not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner
 where p.oid='public.app_import_read(uuid)'::regprocedure and r.rolname='app_import_adapter'
 and not r.rolsuper and not r.rolbypassrls and not r.rolcanlogin and not r.rolinherit and p.prosecdef
 and p.proconfig=array['search_path=""']::text[] and md5(p.prosrc)='7abf1fb0324e2c5c0ea49f4d31851ad8'
 and has_function_privilege('authenticated',p.oid,'execute')
 and not has_function_privilege('anon',p.oid,'execute')
 and not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) where grantee=0 and privilege_type='EXECUTE')) then
 raise exception 'PHASE4B_FUNCTION_DRIFT'; end if;
end $check$;
create or replace function public.app_import_read(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare candidates jsonb; memos jsonb; plans jsonb; items jsonb; places jsonb; records jsonb; trip_currency text; begin
 perform app_import.guard(p_trip);
 -- Request-local invariant, still read through the original adapter RLS.
 select base_currency into trip_currency from public.trips where id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into candidates from public.trip_bucket_list c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into memos from public.trip_memos c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into plans from public.trip_plans c where trip_id=p_trip;
 select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') into items from public.trip_itinerary c where trip_id=p_trip;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.title,'address',c.address,'mapIds',coalesce(payload.data->'map_ids','{}'),'officialBranchId',payload.data->'official_branch_id','fields',
  (select jsonb_object_agg(k,jsonb_build_object('value',payload.data->k,'state',coalesce(c.import_field_state->>k,'unknown'),'locked',payload.data->k='""'::jsonb)) from unnest(array['name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags','intent']) k)) order by c.id),'[]') into places from public.trip_bucket_list c
 cross join lateral (select c.import_data || jsonb_build_object('name_zh',c.title,'intent',c.intent,'category',case c.category when 'accommodation' then 'lodging' when 'medical' then 'emergency_medical' else c.category end,'address',c.address,'description',c.note,'url',c.link,'lat',c.lat,'lng',c.lng)
 || case when c.place_id is not null then jsonb_build_object('map_ids',coalesce(c.import_data->'map_ids','{}')||jsonb_build_object('google',c.place_id)) else '{}' end
 || case when c.price is not null then jsonb_build_object('estimated_cost',coalesce(c.import_data->'estimated_cost','{}')||jsonb_build_object('amount_minor',trunc(c.price*power(10,case when coalesce(c.price_currency,trip_currency) in ('KRW','JPY') then 0 else 2 end))::text,'currency',coalesce(c.price_currency,trip_currency))) else '{}' end as data offset 0) payload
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
commit;
