-- Production copy. Source: supabase/phase3/20261226000500_import_adapter.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- LOCAL SYNTHETIC LAYER C ONLY. Installation does NOT enable imports.

create schema app_import;
revoke all on schema app_import from public,anon,authenticated;
create role app_import_adapter nologin nosuperuser nobypassrls noinherit;
-- Real Supabase: postgres is NOT a superuser. PG16+ gives the creator ADMIN only, so
-- take membership explicitly; without it ALTER OWNER fails and later REVOKEs are no-ops.
grant app_import_adapter to current_user with inherit true, set true;
grant usage on schema public,app_import to app_import_adapter;
-- The writer has no access to schema auth (postgres cannot grant it on Supabase).
create function app_import.uid() returns uuid language sql stable security definer set search_path='' as $$ select auth.uid() $$;
grant execute on function public.app_current_member_id(),public.app_is_active_member(),public.app_trip_role(uuid),public.app_trip_writable(uuid) to app_import_adapter;
create table app_import.state(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into app_import.state values(true,false);
-- Only local-start's database administrator can flip this row. No exposed setter.
create table app_import.batches(
 id uuid primary key default gen_random_uuid(), actor uuid not null, trip uuid not null references public.trips(id),
 request_id text not null, content jsonb not null, receipt jsonb not null, unique(actor,trip,request_id)
);
create table app_import.previews(
 actor uuid not null, trip uuid not null references public.trips(id), hash text not null, body jsonb not null,
 created_at timestamptz not null default now(), primary key(actor,trip,hash)
);
create table app_import.changes(
 seq bigint generated always as identity primary key, batch uuid not null references app_import.batches(id),
 ref text not null, kind text not null, target uuid not null, before_row jsonb, written_row jsonb not null,
 undone boolean not null default false, unique(batch,ref), unique(batch,target)
);
create table public.import_sources(
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
 batch_id uuid not null, client_ref text not null, target_id uuid not null, author uuid not null default auth.uid(),
 source jsonb not null check(source->>'visibility' in ('public','trip','group','personal'))
);
alter table public.import_sources enable row level security;
revoke all on public.import_sources from public,anon,authenticated;
grant select on public.import_sources to authenticated;
create policy import_sources_read on public.import_sources for select to authenticated using(
 public.app_is_active_member() and public.app_trip_role(trip_id) in ('organizer','participant') and
 (author=auth.uid() or source->>'visibility' in ('public','trip') or (source->>'visibility'='group' and exists(select 1 from public.trips t where t.id=trip_id and t.group_id in(select public.app_member_group_ids()))))
);
alter table public.trip_bucket_list add column import_data jsonb not null default '{}',
 add column import_field_state jsonb not null default '{}', add column import_revision bigint not null default 0;
alter table public.trip_memos add column import_data jsonb not null default '{}', add column import_revision bigint not null default 0;
alter table public.trip_plans add column import_data jsonb not null default '{}', add column import_revision bigint not null default 0;
alter table public.trip_itinerary add column import_data jsonb not null default '{}', add column import_revision bigint not null default 0;
create function app_import.revision() returns trigger language plpgsql set search_path='' as $$ begin
 new.import_revision:=case when tg_op='INSERT' then 1 else old.import_revision+1 end; return new;
end $$;
create trigger zz_import_revision before insert or update on public.trip_memos for each row execute function app_import.revision();
create trigger zz_import_revision before insert or update on public.trip_plans for each row execute function app_import.revision();
create trigger zz_import_revision before insert or update on public.trip_itinerary for each row execute function app_import.revision();
create function app_import.payload(c public.trip_bucket_list) returns jsonb language sql stable set search_path='' as $$
 select c.import_data || jsonb_build_object('name_zh',c.title,'intent',c.intent,'category',case c.category when 'accommodation' then 'lodging' when 'medical' then 'emergency_medical' else c.category end,'address',c.address,'description',c.note,'url',c.link,'lat',c.lat,'lng',c.lng)
 || case when c.place_id is not null then jsonb_build_object('map_ids',coalesce(c.import_data->'map_ids','{}')||jsonb_build_object('google',c.place_id)) else '{}' end
 || case when c.price is not null then jsonb_build_object('estimated_cost',coalesce(c.import_data->'estimated_cost','{}')||jsonb_build_object('amount_minor',trunc(c.price*power(10,case when (select base_currency from public.trips where id=c.trip_id) in ('KRW','JPY') then 0 else 2 end))::text,'currency',(select base_currency from public.trips where id=c.trip_id))) else '{}' end
$$;
create function app_import.field_state() returns trigger language plpgsql set search_path='' as $$
declare k text; val jsonb; prev jsonb; data jsonb; restore_state jsonb:=new.import_field_state; restoring boolean; begin
 restoring:=tg_op='UPDATE' and current_user='app_import_adapter' and restore_state is distinct from old.import_field_state;
 if current_user='authenticated' and (new.import_data is distinct from case when tg_op='INSERT' then '{}'::jsonb else old.import_data end or new.import_field_state is distinct from case when tg_op='INSERT' then '{}'::jsonb else old.import_field_state end or new.import_revision<>case when tg_op='INSERT' then 0 else old.import_revision end) then raise exception 'IMPORT_METADATA_READ_ONLY' using errcode='42501'; end if;
 if tg_op='UPDATE' and not restoring and new.place_id is distinct from old.place_id then
  new.import_data:=jsonb_set(new.import_data,'{map_ids}',(coalesce(new.import_data->'map_ids','{}')-'google')||case when new.place_id is null then '{}' else jsonb_build_object('google',new.place_id) end);
 end if;
 if tg_op='UPDATE' and not restoring and old.price is not null and new.price is null then new.import_data:=new.import_data-'estimated_cost'; end if;
 data:=app_import.payload(new);
 new.import_field_state:=case when tg_op='INSERT' then '{}' else old.import_field_state end;
 for k in select unnest(array['name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags','intent']) loop
  val:=data->k;
  if tg_op='UPDATE' then prev:=app_import.payload(old)->k; else prev:=null; end if;
  if tg_op='UPDATE' and prev is not null and prev<>'null'::jsonb and (val is null or val='null'::jsonb) then
   new.import_field_state:=new.import_field_state||jsonb_build_object(k,'cleared');
  elsif val is not null and val<>'null'::jsonb then new.import_field_state:=new.import_field_state||jsonb_build_object(k,'value');
  elsif tg_op='INSERT' then new.import_field_state:=new.import_field_state||jsonb_build_object(k,'missing'); end if;
 end loop;
 if restoring then new.import_field_state:=restore_state; end if;
 new.import_revision:=case when tg_op='INSERT' then 1 else old.import_revision+1 end;
 return new;
end $$;
create trigger zz_import_field_state before insert or update on public.trip_bucket_list for each row execute function app_import.field_state();
-- Helpers are private and resolve the JWT actor even inside SECURITY DEFINER.
create function app_import.guard(p_trip uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 -- Lock the same parent as all pretrip/lifecycle writers before any child/ledger.
 perform 1 from public.trips where id=p_trip for update;
 if not found then raise exception 'IMPORT_FORBIDDEN' using errcode='42501'; end if;
 -- Serialize status/membership and kill-switch changes for the duration of this call.
 perform 1 from public.trip_members where id=public.app_current_member_id() for share;
 perform 1 from public.trip_participants where trip_id=p_trip and member_id=public.app_current_member_id() for share;
 perform 1 from app_import.state for share;
 perform 1 from app_phase1.state for share;
 if app_import.uid() is null or public.app_current_member_id() is null or not public.app_is_active_member()
 or public.app_trip_role(p_trip) not in ('organizer','participant') or not public.app_trip_writable(p_trip)
 or exists(select 1 from public.trips where id=p_trip and legacy_eligible)
 or not exists(select 1 from app_import.state where enabled)
 or not exists(select 1 from app_phase1.state where active)
 or exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock')
 then raise exception 'IMPORT_FORBIDDEN' using errcode='42501'; end if;
end $$;
create function app_import.allowed(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select app_import.uid() is not null and public.app_is_active_member() and public.app_trip_role(p_trip) in ('organizer','participant')
 and public.app_trip_writable(p_trip) and exists(select 1 from public.trips where id=p_trip and not legacy_eligible)
 and exists(select 1 from app_import.state where enabled) and exists(select 1 from app_phase1.state where active)
 and not exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock')
$$;
-- Writer has no authenticated membership: these policies do not widen client access,
-- nor inherit authenticated's formal-only itinerary / RPC-only plan restrictions.
do $$ declare tbl text; begin
 foreach tbl in array array['trips','trip_bucket_list','trip_memos','trip_plans','trip_itinerary','candidate_votes','candidate_private_notes','candidate_list_items','trip_plan_snapshots','activity_participation','actual_visits','import_sources'] loop
  execute format('grant select on public.%I to app_import_adapter',tbl);
  execute format('create policy import_adapter on public.%I for all to app_import_adapter using(app_import.allowed(%s)) with check(app_import.allowed(%s))',tbl,case when tbl='trips' then 'id' else 'trip_id' end,case when tbl='trips' then 'id' else 'trip_id' end);
 end loop;
end $$;
grant select on public.trip_member_ticket_status to app_import_adapter;
create policy import_adapter on public.trip_member_ticket_status for select to app_import_adapter
 using(exists(select 1 from public.trip_itinerary i where i.id=itinerary_id and app_import.allowed(i.trip_id)));
grant insert,update,delete on public.trip_bucket_list,public.trip_memos,public.trip_plans,public.trip_itinerary,public.import_sources to app_import_adapter;
grant select,insert,update,delete on all tables in schema app_import to app_import_adapter;
revoke all on app_import.state from app_import_adapter;
grant usage,select on all sequences in schema app_import to app_import_adapter;
create function public.app_import_access(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_import.guard(p_trip);
 return jsonb_build_object('actorMemberId',public.app_current_member_id(),'canWrite',true,'allowedTargets',jsonb_build_array(jsonb_build_object('type','trip','id',p_trip)),
 'scopes',jsonb_build_array(jsonb_build_object('target',jsonb_build_object('type','trip','id',p_trip),'listIds','[]'::jsonb,'memberIds','[]'::jsonb,'planIds',coalesce((select jsonb_agg(id order by id) from public.trip_plans where trip_id=p_trip and id is distinct from (select active_plan_id from public.trips where id=p_trip)),'[]'))),
 'canFillSharedPlaces',true,'allowPersonalPreferences',false,'candidateTarget',true,'supportedKinds',jsonb_build_array('candidate','place','note','guide','checklist','plan_draft','itinerary'));
end $$;
create function public.app_import_read(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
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
-- Register the server-produced plan and complete snapshot before confirmation.
-- A caller cannot use a hash to substitute content or a different snapshot.
create function public.app_import_prepare(p_trip uuid,p_preview jsonb) returns void language plpgsql security definer set search_path='' as $$ begin
 perform app_import.guard(p_trip);
 if octet_length(p_preview::text)>4194304 or p_preview->>'actorId' is distinct from public.app_current_member_id()::text
 or p_preview#>>'{request,target,type}' is distinct from 'trip' or p_preview#>>'{request,target,id}' is distinct from p_trip::text
 or p_preview->'snapshot' is distinct from public.app_import_read(p_trip) or coalesce(p_preview->>'hash','') !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_PREVIEW'; end if;
 delete from app_import.previews where actor=app_import.uid() and trip=p_trip and created_at<now()-interval '1 hour';
 if (select count(*) from app_import.previews where actor=app_import.uid() and trip=p_trip)>=32 then raise exception 'PREVIEW_LIMIT'; end if;
 insert into app_import.previews(actor,trip,hash,body) values(app_import.uid(),p_trip,p_preview->>'hash',p_preview)
 on conflict(actor,trip,hash) do update set body=app_import.previews.body where app_import.previews.body=excluded.body;
 if not found then raise exception 'PLAN_CONTENT_CONFLICT'; end if;
end $$;
create function public.app_import_preview(p_trip uuid,p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$ declare result jsonb; begin
 perform app_import.guard(p_trip);
 select body into result from app_import.previews where actor=app_import.uid() and trip=p_trip and hash=p_hash and created_at>now()-interval '1 hour';
 if result is null then raise exception 'INVALID_PREVIEW'; end if;
 return result;
end $$;
create function public.app_import_history(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_import.guard(p_trip);
 return coalesce((select jsonb_agg(receipt order by id) from app_import.batches where actor=app_import.uid() and trip=p_trip),'[]');
end $$;
create function app_import.resolve_ref(p_ref text,p_receipt jsonb,p_preview jsonb) returns uuid language plpgsql set search_path='' as $$
declare current_ref text:=p_ref; entry jsonb; result uuid; n integer:=0; begin
 loop
  result:=(p_receipt#>>array['committed',current_ref])::uuid;
  if result is not null then return result; end if;
  select value into entry from jsonb_array_elements(p_preview->'items') where value#>>'{item,client_ref}'=current_ref and value->>'classification'='DUPLICATE';
  if entry is null then return null; end if;
  if entry->>'targetId' is not null then return (entry->>'targetId')::uuid; end if;
  current_ref:=entry->>'duplicateOf'; n:=n+1;
  if current_ref is null or n>500 then return null; end if;
 end loop;
end $$;
create function public.app_import_apply(p_trip uuid,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare p jsonb:=p_input->'preview'; req jsonb:=p#>'{request}'; op jsonb; it jsonb; v jsonb; cell jsonb; k text;
 b app_import.batches; r jsonb; written jsonb; before_value jsonb; cid uuid; pid uuid; v_ref text; kind text; action text;
 c public.trip_bucket_list; m public.trip_memos; pl public.trip_plans; ti public.trip_itinerary; mid uuid; fields jsonb; original jsonb;
begin
 perform app_import.guard(p_trip); mid:=public.app_current_member_id();
 if octet_length(p_input::text)>8388608 or jsonb_typeof(req->'items')<>'array' or jsonb_array_length(req->'items') not between 1 and 500
 or req#>>'{target,type}' is distinct from 'trip' or req#>>'{target,id}' is distinct from p_trip::text or length(req->>'request_id') not between 1 and 128
 or p->>'actorId' is distinct from mid::text then raise exception 'INVALID_INPUT'; end if;
 if exists(select 1 from jsonb_array_elements(req->'items') group by value->>'client_ref' having count(*)>1) then raise exception 'DUPLICATE_REF'; end if;
 select * into b from app_import.batches where actor=app_import.uid() and trip=p_trip and request_id=req->>'request_id' for update;
 if found then
  if b.content is distinct from req then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT'; end if;
  if b.receipt->'appliedHashes' ? (p->>'hash') then return b.receipt; end if;
 end if;
 if not exists(select 1 from app_import.previews where actor=app_import.uid() and trip=p_trip and hash=p->>'hash' and body=p and created_at>now()-interval '1 hour') then raise exception 'INVALID_PREVIEW'; end if;
 if p->'snapshot' is distinct from public.app_import_read(p_trip) then raise exception 'PREVIEW_VERSION_CONFLICT' using errcode='40001'; end if;
 if coalesce((p->>'atomic')::boolean,false) and exists(select 1 from jsonb_array_elements(req->'items') i where not (coalesce(b.receipt->'committed','{}') ? (i->>'client_ref')) and not exists(select 1 from jsonb_array_elements(p_input->'operations') o where o->>'clientRef'=i->>'client_ref')) then raise exception 'ATOMIC_UNRESOLVED'; end if;
 if b.id is null then
  insert into app_import.batches(actor,trip,request_id,content,receipt) values(app_import.uid(),p_trip,req->>'request_id',req,'{}') returning * into b;
  r:=(p_input->'receipt')||jsonb_build_object('batchId',b.id,'actorId',mid,'target',req->'target','requestId',req->>'request_id','createdIds','[]'::jsonb,'updatedIds','[]'::jsonb,'committed','{}'::jsonb,'appliedHashes','[]'::jsonb,'sources','[]'::jsonb);
 else r:=b.receipt||jsonb_build_object('pending',p_input#>'{receipt,pending}'); end if;
 if jsonb_typeof(p_input->'operations')<>'array' then raise exception 'INVALID_OPERATIONS'; end if;
 for op in
  with recursive ancestry(ref,depth) as (
   select o->>'clientRef',0 from jsonb_array_elements(p_input->'operations') o
   union
   select i->>'client_ref',a.depth+1 from ancestry a
    join jsonb_array_elements(req->'items') i on i->'depends_on' ? a.ref where a.depth<500
  ) select o from jsonb_array_elements(p_input->'operations') o
    order by (select max(depth) from ancestry where ref=o->>'clientRef')
 loop
  v_ref:=op->>'clientRef'; kind:=op->>'kind'; action:=op->>'action'; v:=op->'payload'; before_value:=null; written:=null; cid:=null;
  select value into it from jsonb_array_elements(req->'items') where value->>'client_ref'=v_ref;
  if exists(select 1 from jsonb_array_elements_text(it->'depends_on') dep where app_import.resolve_ref(dep,r,p) is null) then raise exception 'UNRESOLVED_DEPENDENCY'; end if;
  if it is null or kind is distinct from it->>'kind' or kind not in ('candidate','place','note','guide','checklist','plan_draft','itinerary')
  or action not in ('add','fill') or op->'sources' is distinct from it->'sources' then raise exception 'UNSUPPORTED_OPERATION'; end if;
  if r->'committed' ? v_ref or exists(select 1 from app_import.changes where batch=b.id and changes.ref=v_ref) then continue; end if;
  if not (p->'confirmableRefs' ? v_ref) then raise exception 'UNCONFIRMED_ITEM'; end if;
  original:=it->'payload';
  if action='add' and v is distinct from (original||case when it ? 'intent' then jsonb_build_object('intent',it->'intent') else '{}' end) then raise exception 'PAYLOAD_CONFLICT'; end if;
  -- Resolve only batch-local candidate references; never accept foreign container IDs.
  if v ? 'place_ref' then
   cid:=app_import.resolve_ref(v->>'place_ref',r,p);
   if cid is null or not exists(select 1 from public.trip_bucket_list where trip_id=p_trip and id=cid) then raise exception 'UNRESOLVED_CANDIDATE'; end if;
  end if;
  if kind in ('candidate','place') then
   if coalesce(jsonb_array_length(v->'list_ids'),0)>0 then raise exception 'LIST_IMPORT_NOT_SUPPORTED'; end if;
   if action='fill' or cid is not null then
    select * into c from public.trip_bucket_list where trip_id=p_trip and id=coalesce(cid,(op->>'targetId')::uuid) for update;
    if not found then raise exception 'CANDIDATE_NOT_FOUND'; end if;
    if cid is null and not exists(select 1 from jsonb_each_text(original->'map_ids') x where app_import.payload(c)#>>array['map_ids',x.key]=x.value)
     and (original->>'official_branch_id' is null or original->>'official_branch_id' is distinct from app_import.payload(c)->>'official_branch_id') then raise exception 'IDENTITY_REQUIRED'; end if;
    before_value:=to_jsonb(c); fields:=app_import.payload(c);
    if fields->'map_ids' is not null and fields->'map_ids'<>'null'::jsonb and exists(select 1 from jsonb_each(original->'map_ids') x where fields#>array['map_ids',x.key] is distinct from x.value) then raise exception 'FIELD_CONFLICT'; end if;
    if original ? 'official_branch_id' and fields->'official_branch_id' is not null and fields->'official_branch_id'<>'null'::jsonb and fields->'official_branch_id' is distinct from original->'official_branch_id' then raise exception 'FIELD_CONFLICT'; end if;
    if it ? 'intent' and it->>'intent' is distinct from c.intent and not exists(select 1 from app_import.changes where batch=b.id and target=c.id and before_row is null) then raise exception 'FIELD_CONFLICT'; end if;
    for k in select jsonb_object_keys(original) loop
     if k in ('map_ids','official_branch_id','list_ids','tags','place_ref','intent') then continue; end if;
     if fields->k is not null and fields->k<>'null'::jsonb and fields->k is distinct from original->k then raise exception 'FIELD_CONFLICT'; end if;
    end loop;
    if cid is not null then
     v:=v-array['place_ref','list_ids','intent'];
     for k in select jsonb_object_keys(v) loop
      if fields->k=v->k then v:=v-k; end if;
     end loop;
    end if;
    for k in select jsonb_object_keys(v) loop
     if k not in ('name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags') or v->k is distinct from original->k or (fields->k is not null and fields->k<>'null'::jsonb) or c.import_field_state->>k in ('cleared','not_applicable') then raise exception 'FIELD_CONFLICT'; end if;
    end loop;
    v:=fields||v;
    update public.trip_bucket_list set title=v->>'name_zh',category=case v->>'category' when 'lodging' then 'accommodation' when 'emergency_medical' then 'medical' else v->>'category' end,address=v->>'address',note=v->>'description',link=v->>'url',place_id=coalesce(v#>>'{map_ids,google}',c.place_id),lat=(v->>'lat')::float8,lng=(v->>'lng')::float8,intent=case when it ? 'intent' and exists(select 1 from app_import.changes where batch=b.id and target=c.id and before_row is null) then it->>'intent' else c.intent end,import_data=v,price=case when v#>>'{estimated_cost,currency}'=(select base_currency from public.trips where id=p_trip) then (v#>>'{estimated_cost,amount_minor}')::numeric/power(10,case when v#>>'{estimated_cost,currency}' in ('KRW','JPY') then 0 else 2 end) else c.price end where id=c.id returning to_jsonb(trip_bucket_list.*) into written;
    cid:=c.id;
   else
    insert into public.trip_bucket_list(trip_id,title,category,address,note,link,lat,lng,place_id,intent,import_data,price)
    values(p_trip,coalesce(v->>'name_zh',v->>'name_local',v->>'name_en',v->>'url'),case v->>'category' when 'lodging' then 'accommodation' when 'emergency_medical' then 'medical' else coalesce(v->>'category','attraction') end,v->>'address',v->>'description',v->>'url',(v->>'lat')::float8,(v->>'lng')::float8,v#>>'{map_ids,google}',coalesce(v->>'intent','discuss'),v,case when v#>>'{estimated_cost,currency}'=(select base_currency from public.trips where id=p_trip) then (v#>>'{estimated_cost,amount_minor}')::numeric/power(10,case when v#>>'{estimated_cost,currency}' in ('KRW','JPY') then 0 else 2 end) else null end)
    returning id,to_jsonb(trip_bucket_list.*) into cid,written;
   end if;
  elsif kind in ('note','guide','checklist') and action='add' then
   insert into public.trip_memos(trip_id,member_id,title,content,type,is_checked,import_data)
   values(p_trip,mid,v->>'title',coalesce(v->>'text',''),'text',coalesce((v->>'done')::boolean,false),v||jsonb_build_object('kind',kind,'candidate_id',cid)) returning id,to_jsonb(trip_memos.*) into cid,written;
  elsif kind='plan_draft' and action='add' then
   if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
   insert into public.trip_plans(trip_id,name,import_data) values(p_trip,v->>'name',v) returning id,to_jsonb(trip_plans.*) into cid,written;
  elsif kind='itinerary' and action='add' then
   pid:=(v->>'plan_id')::uuid;
   -- Auto-create a NON-active draft when no explicit draft was selected.
   if pid is null then
    select target into pid from app_import.changes where batch=b.id and changes.kind='plan_draft' order by seq limit 1;
    if pid is null then
     if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
     insert into public.trip_plans(trip_id,name) values(p_trip,'匯入草稿 '||b.id::text) returning * into pl; pid:=pl.id;
     insert into app_import.changes(batch,ref,kind,target,written_row) values(b.id,'@draft','plan_draft',pid,to_jsonb(pl));
     r:=jsonb_set(r,'{createdIds}',r->'createdIds'||to_jsonb(pid));
    end if;
   end if;
   if not exists(select 1 from public.trip_plans where id=pid and trip_id=p_trip) or pid=(select active_plan_id from public.trips where id=p_trip) then raise exception 'DRAFT_PLAN_REQUIRED'; end if;
   if v ? 'participants' and jsonb_array_length(v->'participants')>0 then raise exception 'PARTICIPANTS_NOT_SUPPORTED'; end if;
   insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,location,start_time,end_time,item_type,note,import_data)
   values(p_trip,pid,cid,(v->>'date')::date-(select start_date from public.trips where id=p_trip)+1,coalesce(v->>'name',(select title from public.trip_bucket_list where id=cid),'匯入行程'),(v#>>'{start,time}')::time,(v#>>'{end,time}')::time,'activity',null,v)
   returning id,to_jsonb(trip_itinerary.*) into cid,written;
  else raise exception 'UNSUPPORTED_OPERATION'; end if;
  insert into app_import.changes(batch,ref,kind,target,before_row,written_row) values(b.id,v_ref,kind,cid,before_value,written) on conflict(batch,target) do update set written_row=excluded.written_row;
  insert into public.import_sources(trip_id,batch_id,client_ref,target_id,author,source) select p_trip,b.id,v_ref,cid,app_import.uid(),value from jsonb_array_elements(op->'sources');
  r:=jsonb_set(r,case when before_value is null then '{createdIds}'::text[] else '{updatedIds}'::text[] end,(case when before_value is null then r->'createdIds' else r->'updatedIds' end)||to_jsonb(cid));
  r:=jsonb_set(r,'{committed}',r->'committed'||jsonb_build_object(v_ref,cid));
  r:=jsonb_set(r,'{sources}',coalesce(r->'sources','[]')||jsonb_build_array(jsonb_build_object('client_ref',v_ref,'target_id',cid,'sources',op->'sources')));
 end loop;
 if jsonb_array_length(p_input->'operations')>0 then r:=jsonb_set(r,'{appliedHashes}',r->'appliedHashes'||jsonb_build_array(p->>'hash')); end if;
 r:=jsonb_set(r,'{createdIds}',coalesce((select jsonb_agg(distinct value) from jsonb_array_elements(r->'createdIds')),'[]'));
 r:=jsonb_set(r,'{updatedIds}',coalesce((select jsonb_agg(distinct value) from jsonb_array_elements(r->'updatedIds') where not (r->'createdIds' @> jsonb_build_array(value))),'[]'));
 update app_import.batches set receipt=r where id=b.id;
 return r;
end $$;
create function public.app_import_undo(p_trip uuid,p_batch uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b app_import.batches; ch app_import.changes; current_row jsonb; reasons jsonb; undone jsonb:='[]'; protected jsonb:='[]'; noop jsonb:='[]'; begin
 perform app_import.guard(p_trip);
 select * into b from app_import.batches where id=p_batch and trip=p_trip and actor=app_import.uid() for update;
 if not found then raise exception 'BATCH_FORBIDDEN' using errcode='42501'; end if;
 -- Children before parents; references on surviving children protect the parent.
 for ch in select * from app_import.changes where batch=b.id order by case kind when 'itinerary' then 0 when 'plan_draft' then 2 else 1 end,seq desc for update loop
  if ch.undone then noop:=noop||to_jsonb(ch.target); continue; end if;
  reasons:='[]'; current_row:=null;
  if ch.kind in ('candidate','place') then
   select to_jsonb(c) into current_row from public.trip_bucket_list c where id=ch.target and trip_id=p_trip for update;
   if exists(select 1 from public.candidate_votes where candidate_id=ch.target) then reasons:=reasons||'"voted"'::jsonb; end if;
   if exists(select 1 from public.candidate_list_items where candidate_id=ch.target) then reasons:=reasons||'"listed"'::jsonb; end if;
   if exists(select 1 from public.candidate_private_notes where candidate_id=ch.target and member_id<>public.app_current_member_id()) then reasons:=reasons||'"private_notes_by_others"'::jsonb; end if;
   if exists(select 1 from public.trip_memos where import_data->>'candidate_id'=ch.target::text) then reasons:=reasons||'"referenced_note"'::jsonb; end if;
   if exists(select 1 from public.trip_itinerary where candidate_id=ch.target) then reasons:=reasons||'"placed"'::jsonb; end if;
  elsif ch.kind='plan_draft' then
   select to_jsonb(c) into current_row from public.trip_plans c where id=ch.target and trip_id=p_trip for update;
   if exists(select 1 from public.trips where active_plan_id=ch.target) or exists(select 1 from public.trip_itinerary where plan_id=ch.target) or exists(select 1 from public.trip_plan_snapshots where plan_id=ch.target) then reasons:=reasons||'"referenced_plan"'::jsonb; end if;
  elsif ch.kind='itinerary' then
   select to_jsonb(c) into current_row from public.trip_itinerary c where id=ch.target and trip_id=p_trip for update;
   if exists(select 1 from public.trip_member_ticket_status where itinerary_id=ch.target) then reasons:=reasons||'"referenced_ticket_status"'::jsonb; end if;
   if exists(select 1 from public.activity_participation where itinerary_id=ch.target) or exists(select 1 from public.actual_visits where itinerary_id=ch.target) then reasons:=reasons||'"referenced_itinerary"'::jsonb; end if;
   if exists(select 1 from public.trips where active_plan_id=(current_row->>'plan_id')::uuid) then reasons:=reasons||'"active_plan"'::jsonb; end if;
  else select to_jsonb(c) into current_row from public.trip_memos c where id=ch.target and trip_id=p_trip for update;
  end if;
  if current_row is distinct from ch.written_row then reasons:=reasons||'"edited_later"'::jsonb; end if;
  if reasons<>'[]' then protected:=protected||jsonb_build_array(jsonb_build_object('id',ch.target,'reasons',reasons)); continue; end if;
  begin
  if ch.before_row is not null then
   update public.trip_bucket_list set title=ch.before_row->>'title',category=ch.before_row->>'category',address=ch.before_row->>'address',note=ch.before_row->>'note',link=ch.before_row->>'link',place_id=ch.before_row->>'place_id',lat=(ch.before_row->>'lat')::float8,lng=(ch.before_row->>'lng')::float8,import_data=ch.before_row->'import_data',import_field_state=ch.before_row->'import_field_state',price=(ch.before_row->>'price')::numeric where id=ch.target;
  elsif ch.kind in ('candidate','place') then delete from public.trip_bucket_list where id=ch.target;
  elsif ch.kind='plan_draft' then delete from public.trip_plans where id=ch.target;
  elsif ch.kind='itinerary' then delete from public.trip_itinerary where id=ch.target;
  else delete from public.trip_memos where id=ch.target; end if;
  exception when foreign_key_violation then
   protected:=protected||jsonb_build_array(jsonb_build_object('id',ch.target,'reasons',jsonb_build_array('referenced')));
   continue;
  end;
  delete from public.import_sources where batch_id=b.id and target_id=ch.target;
  update app_import.changes set undone=true where seq=ch.seq;
  undone:=undone||to_jsonb(ch.target);
 end loop;
 return jsonb_build_object('undoableIds',undone,'protectedRows',protected,'noopIds',noop,'fieldRestores','[]'::jsonb);
end $$;
-- Close the reviewed prototype entry points; no ungated legacy write path remains.
revoke execute on function public.app_apply_import(uuid,text,jsonb,text[],text),public.app_undo_import(uuid) from authenticated;
grant create on schema public to app_import_adapter;
do $$ declare f record; begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='app_import'::regnamespace loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  execute format('grant execute on function %s to app_import_adapter',f.signature);
 end loop;
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname ~ '^app_import_' loop
  execute format('alter function %s owner to app_import_adapter',f.signature);
  execute format('revoke all on function %s from public,anon',f.signature);
  execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
end $$;
revoke create on schema public from app_import_adapter;
-- The field trigger is invoker security and needs its pure payload helper.
grant usage on schema app_import to authenticated;
grant execute on function app_import.payload(public.trip_bucket_list) to authenticated;
