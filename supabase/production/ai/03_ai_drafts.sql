-- Production AI objects. Apply in numeric order; rollback in reverse order.
begin;
do $migration$ begin
 if to_regclass('ai_ops_p4b3.production_v1') is not null then return; end if;
 if to_regnamespace('ai_ops_p4b3') is not null then raise exception 'UNRECOGNIZED_AI_SCHEMA'; end if;
 execute $install$
create schema ai_ops_p4b3;
revoke all on schema ai_ops_p4b3 from public,anon,authenticated;
-- Preserve exact installed definitions, owners and ACLs, including non-default grants.
create table ai_ops_p4b3.function_baseline as
 select p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,
 pg_get_userbyid(p.proowner) owner,p.proacl acl
 from pg_proc p where p.oid in ('public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb)'::regprocedure,
 'public.ai_ops_p4b2_execute(uuid,uuid,jsonb)'::regprocedure,'public.ai_ops_p4b2_undo_preview(uuid,uuid)'::regprocedure);
revoke all on ai_ops_p4b3.function_baseline from public,anon,authenticated;
create role ai_ops_p4b3_writer nologin nosuperuser nobypassrls noinherit;
-- Only inherit the existing restricted import writer; never authenticated or postgres.
do $$ begin
 if exists(select 1 from pg_roles where rolname='app_import_adapter' and (rolsuper or rolbypassrls or rolcanlogin))
 or exists(select 1 from pg_auth_members where member='app_import_adapter'::regrole)
 or exists(select 1 from pg_class where relnamespace='public'::regnamespace and relowner='app_import_adapter'::regrole)
 then raise exception 'P4B3_UNSAFE_ADAPTER'; end if;
end $$;
grant app_import_adapter to ai_ops_p4b3_writer with inherit true, set false;
grant ai_ops_p4b3_writer to current_user with inherit true, set true;
grant usage on schema public,ai_ops_p4b2,ai_ops_p4b3 to ai_ops_p4b3_writer;
grant select,insert,update on ai_ops_p4b2.confirmations to ai_ops_p4b3_writer;
-- ALTER OWNER requires CREATE only during this transaction.
grant execute on function public.app_destinations_read(uuid) to ai_ops_p4b3_writer;
grant execute on function public.ai_connect_assert_proposal(uuid,uuid) to ai_ops_p4b3_writer;
grant create on schema public to ai_ops_p4b3_writer;
alter function public.ai_ops_p4b2_confirmation(uuid,text,uuid,jsonb) owner to ai_ops_p4b3_writer;
alter function public.ai_ops_p4b2_execute(uuid,uuid,jsonb) owner to ai_ops_p4b3_writer;
alter function public.ai_ops_p4b2_undo_preview(uuid,uuid) owner to ai_ops_p4b3_writer;
create table ai_ops_p4b3.confirmations(
 id uuid primary key default gen_random_uuid(),actor uuid not null,member uuid not null,trip uuid not null references public.trips(id),
 request_id text not null,content jsonb not null,identity jsonb not null,preview jsonb not null,
 expires_at timestamptz not null default now()+interval '10 minutes',confirmed boolean not null default false,result jsonb,
 unique(actor,trip,request_id)
);
revoke all on ai_ops_p4b3.confirmations from public,anon,authenticated;
grant select,insert,update on ai_ops_p4b3.confirmations to ai_ops_p4b3_writer;
-- One transaction per call. guard locks trip -> membership/state -> confirmation -> ledger.
create function public.ai_ops_p4b3_draft(p_trip uuid,p_action text,p_id uuid default null,p_body jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ai_ops_p4b3.confirmations; t public.trips; candidate public.trip_bucket_list; pl public.trip_plans;
 stop jsonb; stops jsonb:='[]'; settings jsonb; fresh jsonb; ident jsonb; written jsonb; req jsonb;
 r jsonb; batch_id uuid; item_id uuid; first_day integer; day_number integer; local_date date; hash text; n integer:=0;
begin
 perform app_import.guard(p_trip);
 if exists(select 1 from public.trips where id=p_trip and legacy_eligible) then raise exception 'LEGACY_DRAFT_UNAVAILABLE' using errcode='42501'; end if;
 if p_id is not null then perform public.ai_connect_assert_proposal(p_id,p_trip);end if;
 select * into t from public.trips where id=p_trip;
 settings:=public.app_destinations_read(p_trip);
 if jsonb_typeof(settings->'day_zero') is distinct from 'boolean' then raise exception 'DRAFT_SETTINGS_UNAVAILABLE'; end if;
 first_day:=case when (settings->>'day_zero')::boolean then 0 else 1 end;
 -- Dates are local calendar dates in the trip's explicit start timezone, never UTC dates.
 if t.start_date is null or t.end_date is null or t.end_date<t.start_date
 or not exists(select 1 from pg_timezone_names where name=t.start_timezone) then raise exception 'DRAFT_SETTINGS_UNAVAILABLE'; end if;
 fresh:=jsonb_build_object('version',public.app_import_read(p_trip)->>'version','dayZero',settings->'day_zero',
 'start',t.start_date,'end',t.end_date,'timezone',t.start_timezone,'activePlanId',t.active_plan_id);
 if p_action='prepare' then
  if jsonb_typeof(p_body) is distinct from 'object' or octet_length(p_body::text)>1048576
   or p_body->>'operation' is distinct from 'create_plan_draft' or p_body->'active' is distinct from 'false'::jsonb
   or exists(select 1 from jsonb_object_keys(p_body) k where k not in ('operation','scope','name','active','placements'))
   or jsonb_typeof(p_body->'scope') is distinct from 'object'
   or exists(select 1 from jsonb_object_keys(p_body->'scope') k where k not in ('tripId','requestId','expectedVersion'))
   or p_body#>>'{scope,tripId}' is distinct from p_trip::text
   or coalesce(length(p_body#>>'{scope,requestId}'),0) not between 1 and 128
   or coalesce(length(btrim(p_body->>'name')),0) not between 1 and 80
   or jsonb_typeof(p_body->'placements') is distinct from 'array' then raise exception 'INVALID_INPUT'; end if;
  if jsonb_array_length(p_body->'placements') not between 1 and 100 then raise exception 'INVALID_INPUT'; end if;
  ident:=p_body #- '{scope,expectedVersion}';
  select * into c from ai_ops_p4b3.confirmations where actor=app_import.uid() and trip=p_trip and request_id=p_body#>>'{scope,requestId}' for update;
  if found and c.member is distinct from public.app_current_member_id() then raise exception 'CONFIRMATION_REQUIRED'; end if;
  if found and c.identity is distinct from ident then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT'; end if;
  if c.result is not null then return to_jsonb(c)-'actor'-'member'; end if;
  if p_body#>>'{scope,expectedVersion}' is distinct from fresh->>'version' then raise exception 'RECONFIRM_REQUIRED'; end if;
  if exists(select 1 from app_import.batches where actor=app_import.uid() and trip=p_trip and request_id=p_body#>>'{scope,requestId}') then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT'; end if;
  -- Validate every reference/time/date before the first business insert.
  for stop in select value from jsonb_array_elements(p_body->'placements') loop
   if jsonb_typeof(stop) is distinct from 'object'
    or exists(select 1 from jsonb_object_keys(stop) k where k not in ('candidateId','day','start','end'))
    or coalesce(stop->>'day','') !~ '^[0-9]{1,4}$'
    or coalesce(stop->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or coalesce(stop->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or stop->>'start'>=stop->>'end' then raise exception 'DRAFT_INVALID_STOP'; end if;
   day_number:=(stop->>'day')::integer; local_date:=t.start_date+day_number-first_day;
   if local_date<t.start_date or local_date>t.end_date then raise exception 'DATE_OUT_OF_RANGE'; end if;
   select * into candidate from public.trip_bucket_list where id=(stop->>'candidateId')::uuid and trip_id=p_trip and deleted_at is null;
   if not found then raise exception 'DRAFT_CANDIDATE_FORBIDDEN'; end if;
   if exists(select 1 from jsonb_array_elements(stops) s where (s->>'day')::integer=day_number and s->>'start'<stop->>'end' and stop->>'start'<s->>'end') then raise exception 'DRAFT_TIME_CONFLICT'; end if;
   stops:=stops||jsonb_build_array(stop||jsonb_build_object('date',local_date,'name',candidate.title));
  end loop;
  if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
  hash:=encode(sha256(convert_to((ident||fresh||stops)::text,'UTF8')),'hex');
  insert into ai_ops_p4b3.confirmations(actor,member,trip,request_id,content,identity,preview)
   values(app_import.uid(),public.app_current_member_id(),p_trip,p_body#>>'{scope,requestId}',p_body,ident,jsonb_build_object('hash',hash,'snapshot',fresh,'stops',stops))
  on conflict(actor,trip,request_id) do update set
   id=case when ai_ops_p4b3.confirmations.content=excluded.content and ai_ops_p4b3.confirmations.preview=excluded.preview and ai_ops_p4b3.confirmations.expires_at>now() then ai_ops_p4b3.confirmations.id else gen_random_uuid() end,
   confirmed=case when ai_ops_p4b3.confirmations.content=excluded.content and ai_ops_p4b3.confirmations.preview=excluded.preview and ai_ops_p4b3.confirmations.expires_at>now() then ai_ops_p4b3.confirmations.confirmed else false end,
   content=excluded.content,preview=excluded.preview,expires_at=excluded.expires_at returning * into c;
 elsif p_action in ('read','confirm','execute') then
  select * into c from ai_ops_p4b3.confirmations where id=p_id and actor=app_import.uid() and member=public.app_current_member_id() and trip=p_trip for update;
  if not found then raise exception 'CONFIRMATION_REQUIRED'; end if;
  if p_action='execute' then
   if (p_body #- '{scope,expectedVersion}') is distinct from c.identity then raise exception 'CONFIRMATION_SCOPE_CHANGED'; end if;
   if not c.confirmed then raise exception 'CONFIRMATION_REQUIRED'; end if;
   if c.result is not null then return jsonb_build_object('result',c.result,'replayed',true); end if;
  end if;
  if p_action in ('confirm','execute') and c.result is null then
   if c.expires_at<=now() or c.preview->'snapshot' is distinct from fresh then raise exception 'RECONFIRM_REQUIRED'; end if;
   if p_action='confirm' then update ai_ops_p4b3.confirmations set confirmed=true where id=c.id returning * into c;
   else
    if p_body is distinct from c.content then raise exception 'CONFIRMATION_SCOPE_CHANGED'; end if;
    -- Recheck all references before inserting. The trip lock prevents compliant lifecycle/settings writers racing.
    for stop in select value from jsonb_array_elements(c.preview->'stops') loop
     perform 1 from public.trip_bucket_list where id=(stop->>'candidateId')::uuid and trip_id=p_trip and deleted_at is null for share;
     if not found then raise exception 'DRAFT_CANDIDATE_FORBIDDEN'; end if;
    end loop;
    if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
    req:=jsonb_build_object('schema_version','1.0','request_id',c.request_id,'mode','preview','target',jsonb_build_object('type','trip','id',p_trip),'items','[]'::jsonb);
    insert into app_import.batches(actor,trip,request_id,content,receipt) values(c.actor,p_trip,c.request_id,req,'{}') returning id into batch_id;
    insert into public.trip_plans(trip_id,name,import_data) values(p_trip,c.content->>'name',jsonb_build_object('active',false,'authorizationId',c.id)) returning * into pl;
    if (select active_plan_id from public.trips where id=p_trip) is distinct from t.active_plan_id then raise exception 'DRAFT_ACTIVATION_FORBIDDEN'; end if;
    insert into app_import.changes(batch,ref,kind,target,written_row) values(batch_id,'draft','plan_draft',pl.id,to_jsonb(pl));
    r:=jsonb_build_object('batchId',batch_id,'actorId',c.member,'target',req->'target','requestId',c.request_id,'digest',c.preview->'hash','at',now(),
     'counts',jsonb_build_object('NEW',jsonb_array_length(c.preview->'stops')+1,'FILL_BLANKS',0,'DUPLICATE',0,'CONFLICT',0,'REQUIRES_CONFIRMATION',0,'REJECTED',0),'createdIds',jsonb_build_array(pl.id),'updatedIds','[]'::jsonb,
     'pending','[]'::jsonb,'warnings','[]'::jsonb,'committed',jsonb_build_object('draft',pl.id),'appliedHashes',jsonb_build_array(c.preview->>'hash'),'sources','[]'::jsonb,'draftId',pl.id);
    for stop in select value from jsonb_array_elements(c.preview->'stops') loop
     n:=n+1;
     insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,location,start_time,end_time,item_type,import_data)
      values(p_trip,pl.id,(stop->>'candidateId')::uuid,(stop->>'day')::integer,stop->>'name',(stop->>'start')::time,(stop->>'end')::time,'activity',stop||jsonb_build_object('timezone',t.start_timezone))
      returning id,to_jsonb(trip_itinerary.*) into item_id,written;
     insert into app_import.changes(batch,ref,kind,target,written_row) values(batch_id,'stop-'||n,'itinerary',item_id,written);
     r:=jsonb_set(r,'{createdIds}',r->'createdIds'||to_jsonb(item_id));
     r:=jsonb_set(r,'{committed}',r->'committed'||jsonb_build_object('stop-'||n,item_id));
    end loop;
    update app_import.batches set receipt=r where id=batch_id;
    update ai_ops_p4b3.confirmations set result=r where id=c.id;
    return jsonb_build_object('result',r,'replayed',false);
   end if;
  end if;
 else raise exception 'INVALID_CONFIRMATION_ACTION'; end if;
 return to_jsonb(c)-'actor'-'member';
end $$;
alter function public.ai_ops_p4b3_draft(uuid,text,uuid,jsonb) owner to ai_ops_p4b3_writer;
revoke create on schema public from ai_ops_p4b3_writer;
revoke all on function public.ai_ops_p4b3_draft(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_ops_p4b3_draft(uuid,text,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';

create table ai_ops_p4b3.production_v1(version integer primary key check(version=1));
insert into ai_ops_p4b3.production_v1 values(1);
revoke all on ai_ops_p4b3.production_v1 from public,anon,authenticated;
$install$;
end $migration$;
commit;
