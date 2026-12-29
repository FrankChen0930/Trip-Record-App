-- Unified authorization and reversible operations. Local round; apply after 06.
begin;
do $migration$ begin
 if to_regclass('ai_unified.production_v1') is not null then return; end if;
 execute $install$
create schema ai_unified;
revoke all on schema ai_unified from public,anon,authenticated,ai_connect_broker;
create role ai_unified_writer nologin nosuperuser nobypassrls noinherit;
grant ai_create_writer to ai_unified_writer with inherit true,set false;
grant ai_unified_writer to current_user with inherit true,set true;
grant usage on schema public,ai_unified,ai_connect,app_import,app_pretrip to ai_unified_writer;
create table ai_unified.baseline as
 select p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner
 from pg_proc p where p.oid in ('public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text,text,uuid[])'::regprocedure,'public.ai_connect_connections()'::regprocedure,'public.ai_connect_proposals_supported()'::regprocedure);
create table ai_unified.constraints_baseline as select conname,pg_get_constraintdef(oid) definition from pg_constraint where conrelid='ai_connect.grants'::regclass and contype='c';
do $$ declare r record;begin
 for r in select * from ai_unified.constraints_baseline where definition like '%expires_at%' or definition like '%operations%' loop
 execute format('alter table ai_connect.grants drop constraint %I',r.conname);end loop;
end $$;
alter table ai_connect.grants add column write_mode text not null default 'propose' check(write_mode in ('direct','propose','read_only'));
alter table ai_connect.grants add column unified_activity boolean not null default false;
alter table ai_connect.clients add column unified_scope_default boolean not null default false;
alter table ai_connect.clients alter column unified_scope_default set default true;
alter table ai_connect.grants alter column expires_at set default 'infinity';
alter table ai_connect.grants add constraint unified_operations check(cardinality(operations) between 1 and 32 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging','add_expense','get_shared_summary','propose_shared_update','update_flight','update_lodging','assign_owner','claim_owner','set_planner','set_booking_status','add_itinerary_item','update_itinerary_item','undo_operation']::text[]);
create or replace function public.ai_connect_authorize(p_client uuid,p_trips uuid[],p_operations text[],p_resource text,p_hash text,p_redirect text,p_challenge text,p_mode text,p_excluded uuid[],p_write_mode text) returns uuid
language plpgsql security definer set search_path='' as $$ declare gid uuid; begin
 if not public.app_is_active_member() or p_write_mode is null or p_write_mode not in ('direct','propose','read_only') or p_mode is null or p_mode not in ('trips','created','accessible') or p_trips is null or p_excluded is null or p_operations is null
 or exists(select 1 from unnest(p_trips||p_excluded) tid where not public.app_can_read_trip(tid))
 or not exists(select 1 from ai_connect.clients where id=p_client and enabled and p_redirect=any(redirect_uris)) then raise exception 'CONSENT_REFUSED';end if;
 -- Serializes reconsent for this user/client; cancel never reaches this transaction.
 perform pg_advisory_xact_lock(hashtextextended(app_import.uid()::text||p_client::text,0));
 insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode,excluded_trip_ids,revoked_at,write_mode,unified_activity)
 values(p_client,app_import.uid(),public.app_current_member_id(),p_trips,p_operations,p_resource,p_mode,p_excluded,'infinity',p_write_mode,true) returning id into gid;
 insert into ai_connect.codes(hash,grant_id,redirect_uri,challenge) values(p_hash,gid,p_redirect,p_challenge);
 -- Infinity is the pending marker: every existing authorization guard refuses it.
 -- Only the broker activation RPC can clear it after a validated code exchange.
 return gid;
end $$;

-- Keep the original seven/nine-argument consent routines and their owners.
-- Their inserts use unified_activity=false; only the new signature opts in.
create or replace function public.ai_connect_connections() returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'client',coalesce(c.name,'已停用的連線'),'trips',g.trip_ids,'mode',g.grant_mode,'exclusions',g.excluded_trip_ids,'operations',g.operations,'writeMode',g.write_mode,'expiresAt',case when isfinite(g.expires_at) then g.expires_at::text else null end,'revokedAt',g.revoked_at) order by g.created_at desc),'[]'::jsonb)
 from ai_connect.grants g left join ai_connect.clients c on c.id=g.client_id where g.user_id=app_import.uid()
$$;
create table ai_unified.operations(
 id uuid primary key default gen_random_uuid(),grant_id uuid not null references ai_connect.grants,
 actor uuid not null,client_id uuid not null,member_id uuid not null,trip_id uuid,operation text not null,
 request_id text not null check(length(request_id) between 1 and 128),input jsonb not null,
 status text not null default 'pending',created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '24 hours',
 result jsonb,shared_snapshot jsonb,undo_of uuid references ai_unified.operations,trip_revision bigint,
 unique(actor,client_id,request_id)
);
create table ai_unified.revisions(trip_id uuid primary key,revision bigint not null default 0);
create table ai_unified.changes(seq bigint generated always as identity primary key,operation_id uuid not null references ai_unified.operations,
 table_name text not null,row_id uuid not null,before_data jsonb,after_data jsonb,unique(operation_id,table_name,row_id));
-- Follow every FK descendant of trips, including internal tables without trip_id.
-- This helper is owned by the installer so RLS cannot hide a dependency from undo.
create function ai_unified.dependency_trip(p_table oid,p_row jsonb,p_seen oid[] default '{}') returns uuid
language plpgsql security definer set search_path='' as $$
declare c record;parent jsonb;predicate text;tid uuid;begin
 if p_table='public.trips'::regclass then return (p_row->>'id')::uuid;end if;
 if p_table=any(p_seen) then return null;end if;
 if p_row ? 'trip_id' then return (p_row->>'trip_id')::uuid;end if;
 if p_row ? 'trip' then return (p_row->>'trip')::uuid;end if;
 for c in select * from pg_catalog.pg_constraint where conrelid=p_table and contype='f' loop
  select string_agg(format('to_jsonb(t)->%L=$1->%L',b.attname,a.attname),' and ')
  into predicate from unnest(c.conkey,c.confkey) k(a,b)
  join pg_catalog.pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.a
  join pg_catalog.pg_attribute b on b.attrelid=c.confrelid and b.attnum=k.b;
  execute format('select to_jsonb(t) from %s t where %s',c.confrelid::regclass,predicate) into parent using p_row;
  if parent is not null then
   tid:=ai_unified.dependency_trip(c.confrelid,parent,p_seen||p_table);
   if tid is not null then return tid;end if;
  end if;
 end loop;
 return null;
end $$;
revoke all on function ai_unified.dependency_trip(oid,jsonb,oid[]) from public,anon,authenticated,ai_connect_broker;
grant execute on function ai_unified.dependency_trip(oid,jsonb,oid[]) to ai_unified_writer;
create function ai_unified.install_dependency_guards() returns void
language plpgsql set search_path='' as $$ declare t record;begin
 for t in with recursive deps(rel) as (
  select 'public.trips'::regclass::oid union
  select c.conrelid from pg_catalog.pg_constraint c join deps d on c.confrelid=d.rel where c.contype='f'
 ) select rel from deps loop
  if not exists(select 1 from pg_catalog.pg_trigger where tgrelid=t.rel and tgname='unified_capture') then
   execute format('create trigger unified_capture after insert or update or delete on %s for each row execute function ai_unified.capture()',t.rel::regclass);
  end if;
 end loop;
end $$;
revoke all on function ai_unified.install_dependency_guards() from public,anon,authenticated,ai_connect_broker;
-- A revision is advanced even for an edit that restores the same values. Undo cannot erase later edits.
create function ai_unified.capture() returns trigger language plpgsql security definer set search_path='' as $$
declare tid uuid; oid uuid; begin
 tid:=case when tg_table_name='trips' then coalesce((to_jsonb(new)->>'id')::uuid,(to_jsonb(old)->>'id')::uuid) else coalesce((to_jsonb(new)->>'trip_id')::uuid,(to_jsonb(old)->>'trip_id')::uuid) end;
 if tid is null and tg_table_name in ('flight_segment_passengers','lodging_stay_members','wallet_item_holders','booking_private_details','trip_member_ticket_status') then
  if tg_table_name='flight_segment_passengers' then tid:=public.travel_ref_trip('flight_segment',(coalesce(to_jsonb(new),to_jsonb(old))->>'segment_id')::uuid);
  elsif tg_table_name='lodging_stay_members' then tid:=public.travel_ref_trip('lodging_stay',(coalesce(to_jsonb(new),to_jsonb(old))->>'stay_id')::uuid);
  elsif tg_table_name='wallet_item_holders' then tid:=public.travel_ref_trip('wallet_item',(coalesce(to_jsonb(new),to_jsonb(old))->>'wallet_item_id')::uuid);
  elsif tg_table_name='booking_private_details' then tid:=public.travel_ref_trip(coalesce(to_jsonb(new),to_jsonb(old))->>'ref_type',(coalesce(to_jsonb(new),to_jsonb(old))->>'ref_id')::uuid);
  else select trip_id into tid from public.trip_itinerary where id=(coalesce(to_jsonb(new),to_jsonb(old))->>'itinerary_id')::uuid;end if;
 end if;
 if tid is null then tid:=ai_unified.dependency_trip(tg_relid,coalesce(to_jsonb(new),to_jsonb(old)));end if;
 if tid is null then return coalesce(new,old);end if;
 insert into ai_unified.revisions(trip_id,revision) values(tid,1) on conflict(trip_id) do update set revision=ai_unified.revisions.revision+1;
 if tg_table_name not in ('trips','trip_bucket_list','trip_plans','trip_itinerary','flight_segments','lodging_stays','wallet_items') then return coalesce(new,old);end if;
 oid:=nullif(current_setting('ai_unified.operation',true),'')::uuid;
 if exists(select 1 from ai_unified.operations where id=oid and status='running' and actor=app_import.uid()) then
  update ai_unified.operations set trip_id=coalesce(trip_id,tid) where id=oid;
  insert into ai_unified.changes(operation_id,table_name,row_id,before_data,after_data)
   values(oid,tg_table_name,coalesce((to_jsonb(new)->>'id')::uuid,(to_jsonb(old)->>'id')::uuid),case when tg_op<>'INSERT' then to_jsonb(old) end,case when tg_op<>'DELETE' then to_jsonb(new) end) on conflict(operation_id,table_name,row_id) do update set after_data=excluded.after_data;
 end if;
 return coalesce(new,old);
end $$;
do $$ declare t text;begin
 foreach t in array array['trips','trip_bucket_list','trip_plans','trip_itinerary','flight_segments','lodging_stays','wallet_items','trip_participants','trip_expenses','candidate_votes','candidate_private_notes','candidate_list_items','trip_plan_snapshots','candidate_lists','trip_memos','trip_photos','trip_journals','flight_segment_passengers','lodging_stay_members','wallet_item_holders','booking_private_details','trip_member_ticket_status','booking_payment_events','travel_timeline_refs'] loop
 execute format('create trigger unified_capture after insert or update or delete on public.%I for each row execute function ai_unified.capture()',t);
 end loop;
end $$;
select ai_unified.install_dependency_guards();
-- Restricted role: App edit predicates still apply; no global Import gate is changed.
grant execute on function public.travel_can_edit(uuid),public.travel_ref_trip(text,uuid),public.app_can_read_trip(uuid),public.app_is_active_member(),public.app_current_member_id(),public.app_trip_writable(uuid),public.app_trip_role(uuid),public.app_member_group_ids(),public.app_save_travel_booking(text,uuid,integer,jsonb,uuid[]),public.app_travel_booking_members(text,uuid),public.ai_connect_effective_trips(uuid),public.app_destinations_read(uuid),public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid,jsonb),public.app_mates_read(uuid),public.app_mates_write(uuid,uuid,integer,uuid,text,jsonb,boolean),public.app_mates_planner(uuid,uuid,integer,uuid),public.app_mates_undo(uuid,uuid,uuid) to ai_unified_writer;
do $$ declare t text;begin
 foreach t in array array['trip_bucket_list','trip_plans','trip_itinerary','flight_segments','lodging_stays','wallet_items'] loop
 execute format('grant select,insert,update,delete on public.%I to ai_unified_writer',t);
 execute format('create policy unified_writer on public.%I to ai_unified_writer using(public.travel_can_edit(trip_id)%s) with check(public.travel_can_edit(trip_id)%s)',t,case when t='wallet_items' then ' and created_by=public.app_current_member_id()' else '' end,case when t='wallet_items' then ' and created_by=public.app_current_member_id()' else '' end);
 end loop;
end $$;
grant select,delete on public.trips to ai_unified_writer;
grant select,delete on public.travel_timeline_refs to ai_unified_writer;
create policy unified_undo_timeline on public.travel_timeline_refs to ai_unified_writer using(public.travel_can_edit(trip_id)) with check(false);
grant select,delete on public.trip_participants to ai_unified_writer;
create policy unified_undo_creator_participant_read on public.trip_participants for select to ai_unified_writer using(exists(select 1 from public.trips t where t.id=trip_id and t.organizer_member_id=public.app_current_member_id()));
create policy unified_undo_creator_participant on public.trip_participants for delete to ai_unified_writer using(member_id=public.app_current_member_id() and exists(select 1 from public.trips t where t.id=trip_id and t.organizer_member_id=public.app_current_member_id()));
create policy unified_delete on public.trips for delete to ai_unified_writer using(public.travel_can_edit(id));
grant select on public.trip_members to ai_unified_writer;
create policy unified_member_check on public.trip_members for select to ai_unified_writer using(true);
grant update(status) on public.trip_members to ai_unified_writer;
create policy unified_member_lock on public.trip_members for update to ai_unified_writer using(true) with check(false);
create function public.ai_unified_member_active(p_user uuid,p_member uuid) returns boolean language sql volatile security definer set search_path='' as $$
 select exists(select 1 from public.trip_members where id=p_member and user_id=p_user and status='active' for share)
$$;
-- Strict database validation uses the exact JSON Schemas also published by HTTP/MCP.
create table ai_unified.schemas(operation text primary key,schema jsonb not null);
create function ai_unified.validate(s jsonb,v jsonb) returns void language plpgsql set search_path='' as $$
declare k text;item jsonb;typ text:=case when jsonb_typeof(s->'type')='array' then s->'type'->>0 else s->>'type' end;begin
 if v is null or v='null'::jsonb then
  if coalesce(s->'type' ? 'null',false) then return;end if;raise exception 'INVALID_INPUT';end if;
 if typ='object' then
  if jsonb_typeof(v)<>'object' then raise exception 'INVALID_INPUT';end if;
  if exists(select 1 from jsonb_array_elements_text(s->'required') r where not v ? r) or exists(select 1 from jsonb_object_keys(v) r where not (s->'properties') ? r) then raise exception 'INVALID_INPUT';end if;
  for k,item in select * from jsonb_each(v) loop perform ai_unified.validate(s#>array['properties',k],item);end loop;
 elsif typ='array' then
  if jsonb_typeof(v)<>'array' then raise exception 'INVALID_INPUT';end if;
  if jsonb_array_length(v)<coalesce((s->>'minItems')::int,0) or jsonb_array_length(v)>coalesce((s->>'maxItems')::int,100) then raise exception 'INVALID_INPUT';end if;
  for item in select value from jsonb_array_elements(v) loop perform ai_unified.validate(s->'items',item);end loop;
 elsif typ='string' then
  k:=v#>>'{}';
  if jsonb_typeof(v)<>'string' or length(btrim(k))=0 or length(k)<coalesce((s->>'minLength')::int,1) or length(k)>coalesce((s->>'maxLength')::int,1024)
   or (s ? 'pattern' and k !~ (s->>'pattern')) then raise exception 'INVALID_INPUT';end if;
  if s->>'format'='uuid' then perform k::uuid;end if;
  if s->>'format'='date' and (k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(k::date,'YYYY-MM-DD')<>k) then raise exception 'INVALID_INPUT';end if;
 elsif typ='integer' then
  if jsonb_typeof(v)<>'number' or (v::text)::numeric<>trunc((v::text)::numeric) or (v::text)::numeric<coalesce((s->>'minimum')::numeric,0) or (v::text)::numeric>coalesce((s->>'maximum')::numeric,2147483647) then raise exception 'INVALID_INPUT';end if;
 elsif typ='boolean' then if jsonb_typeof(v)<>'boolean' then raise exception 'INVALID_INPUT';end if;
 else raise exception 'INVALID_INPUT';end if;
 if s ? 'enum' and not exists(select 1 from jsonb_array_elements(s->'enum') e where e=v) then raise exception 'INVALID_INPUT';end if;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then raise exception 'INVALID_INPUT';
end $$;
insert into ai_unified.schemas values('create_trip','{"type":"object","properties":{"requestId":{"type":"string","minLength":1,"maxLength":128,"description":"同一提案重試必須使用相同的請求編號。"},"name":{"type":"string","minLength":1,"maxLength":100},"startDate":{"type":"string","format":"date"},"endDate":{"type":"string","format":"date"},"timezone":{"type":"string","minLength":1,"maxLength":64},"currency":{"type":"string","pattern":"^[A-Z]{3}$"},"travelers":{"type":"integer","minimum":1,"maximum":999},"flights":{"type":"array","items":{"type":"object","properties":{"flightNumber":{"type":"string","minLength":1,"maxLength":16},"departure":{"type":"object","properties":{"airport":{"type":"string","pattern":"^[A-Z]{3}$"},"date":{"type":"string","format":"date"},"time":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"timezone":{"type":"string","minLength":1,"maxLength":64},"terminal":{"type":"string","minLength":1,"maxLength":24}},"required":["airport","date","time","timezone"],"additionalProperties":false},"arrival":{"type":"object","properties":{"airport":{"type":"string","pattern":"^[A-Z]{3}$"},"date":{"type":"string","format":"date"},"time":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"timezone":{"type":"string","minLength":1,"maxLength":64},"terminal":{"type":"string","minLength":1,"maxLength":24}},"required":["airport","date","time","timezone"],"additionalProperties":false},"status":{"type":"string","enum":["tentative","confirmed"]}},"required":["flightNumber","departure","arrival","status"],"additionalProperties":false},"minItems":1,"maxItems":12},"lodgings":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string","minLength":1,"maxLength":150},"address":{"type":"string","minLength":1,"maxLength":300},"checkIn":{"type":"string","format":"date"},"checkOut":{"type":"string","format":"date"},"timezone":{"type":"string","minLength":1,"maxLength":64},"status":{"type":"string","enum":["tentative","confirmed"]},"url":{"type":"string","minLength":1,"maxLength":1024}},"required":["name","checkIn","checkOut","timezone","status"],"additionalProperties":false},"minItems":1,"maxItems":12},"note":{"type":"string","minLength":1,"maxLength":500}},"required":["requestId","name","startDate","endDate","timezone"],"additionalProperties":false}');
insert into ai_unified.schemas values('add_flight','{"type":"object","properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"flight":{"type":"object","properties":{"flightNumber":{"type":"string","minLength":1,"maxLength":16},"departure":{"type":"object","properties":{"airport":{"type":"string","pattern":"^[A-Z]{3}$"},"date":{"type":"string","format":"date"},"time":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"timezone":{"type":"string","minLength":1,"maxLength":64},"terminal":{"type":"string","minLength":1,"maxLength":24}},"required":["airport","date","time","timezone"],"additionalProperties":false},"arrival":{"type":"object","properties":{"airport":{"type":"string","pattern":"^[A-Z]{3}$"},"date":{"type":"string","format":"date"},"time":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"timezone":{"type":"string","minLength":1,"maxLength":64},"terminal":{"type":"string","minLength":1,"maxLength":24}},"required":["airport","date","time","timezone"],"additionalProperties":false},"status":{"type":"string","enum":["tentative","confirmed"]}},"required":["flightNumber","departure","arrival","status"],"additionalProperties":false}},"required":["scope","flight"],"additionalProperties":false}');
insert into ai_unified.schemas values('add_lodging','{"type":"object","properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"lodging":{"type":"object","properties":{"name":{"type":"string","minLength":1,"maxLength":150},"address":{"type":"string","minLength":1,"maxLength":300},"checkIn":{"type":"string","format":"date"},"checkOut":{"type":"string","format":"date"},"timezone":{"type":"string","minLength":1,"maxLength":64},"status":{"type":"string","enum":["tentative","confirmed"]},"url":{"type":"string","minLength":1,"maxLength":1024}},"required":["name","checkIn","checkOut","timezone","status"],"additionalProperties":false}},"required":["scope","lodging"],"additionalProperties":false}');
insert into ai_unified.schemas values('add_candidates','{"type":"object","properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"candidates":{"type":"array","items":{"type":"object","properties":{"clientRef":{"type":"string","minLength":1,"maxLength":128},"name":{"type":"string","minLength":1,"maxLength":500},"category":{"type":"string","minLength":1,"maxLength":64}},"required":["clientRef","name","category"],"additionalProperties":false},"minItems":1,"maxItems":50},"selectedRefs":{"type":"array","items":{"type":"string","minLength":1,"maxLength":128},"minItems":1,"maxItems":50}},"required":["scope","candidates","selectedRefs"],"additionalProperties":false}');
insert into ai_unified.schemas values('create_plan_draft','{"type":"object","properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"name":{"type":"string","minLength":1,"maxLength":80},"active":{"type":"boolean","enum":[false]},"placements":{"type":"array","items":{"type":"object","properties":{"candidateId":{"type":"string","format":"uuid"},"day":{"type":"integer","minimum":0,"maximum":9999},"start":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"end":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"}},"required":["candidateId","day","start","end"],"additionalProperties":false},"minItems":1,"maxItems":50}},"required":["scope","name","active","placements"],"additionalProperties":false}');
insert into ai_unified.schemas values('update_flight','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"itemId":{"type":"string","format":"uuid"},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647},"flight":{"type":"object","properties":{"flightNumber":{"type":"string","minLength":1,"maxLength":16},"departure":{"type":"object","properties":{"airport":{"type":"string","pattern":"^[A-Z]{3}$"},"date":{"type":"string","format":"date"},"time":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"timezone":{"type":"string","minLength":1,"maxLength":64},"terminal":{"type":"string","minLength":1,"maxLength":24}},"required":["airport","date","time","timezone"],"additionalProperties":false},"arrival":{"type":"object","properties":{"airport":{"type":"string","pattern":"^[A-Z]{3}$"},"date":{"type":"string","format":"date"},"time":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"timezone":{"type":"string","minLength":1,"maxLength":64},"terminal":{"type":"string","minLength":1,"maxLength":24}},"required":["airport","date","time","timezone"],"additionalProperties":false},"status":{"type":"string","enum":["tentative","confirmed"]}},"required":["flightNumber","departure","arrival","status"],"additionalProperties":false}},"required":["scope","itemId","expectedVersion","flight"]}');
insert into ai_unified.schemas values('update_lodging','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"itemId":{"type":"string","format":"uuid"},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647},"lodging":{"type":"object","properties":{"name":{"type":"string","minLength":1,"maxLength":150},"address":{"type":"string","minLength":1,"maxLength":300},"checkIn":{"type":"string","format":"date"},"checkOut":{"type":"string","format":"date"},"timezone":{"type":"string","minLength":1,"maxLength":64},"status":{"type":"string","enum":["tentative","confirmed"]},"url":{"type":"string","minLength":1,"maxLength":1024}},"required":["name","checkIn","checkOut","timezone","status"],"additionalProperties":false}},"required":["scope","itemId","expectedVersion","lodging"]}');
insert into ai_unified.schemas values('assign_owner','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"itemId":{"type":"string","format":"uuid"},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647},"memberId":{"type":["string","null"],"format":"uuid"}},"required":["scope","itemId","expectedVersion","memberId"]}');
insert into ai_unified.schemas values('claim_owner','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"itemId":{"type":"string","format":"uuid"},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}},"required":["scope","itemId","expectedVersion"]}');
insert into ai_unified.schemas values('set_planner','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647},"memberId":{"type":["string","null"],"format":"uuid"}},"required":["scope","expectedVersion","memberId"]}');
insert into ai_unified.schemas values('set_booking_status','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"itemId":{"type":"string","format":"uuid"},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647},"status":{"type":"string","enum":["pending","booked","cancelled"]}},"required":["scope","itemId","expectedVersion","status"]}');
insert into ai_unified.schemas values('add_itinerary_item','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"item":{"type":"object","additionalProperties":false,"required":["name","day","start","end"],"properties":{"name":{"type":"string","minLength":1,"maxLength":300},"day":{"type":"integer","minimum":0,"maximum":9999},"start":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"end":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"}}}},"required":["scope","item"]}');
insert into ai_unified.schemas values('update_itinerary_item','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"itemId":{"type":"string","format":"uuid"},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647},"item":{"type":"object","additionalProperties":false,"required":["name","day","start","end"],"properties":{"name":{"type":"string","minLength":1,"maxLength":300},"day":{"type":"integer","minimum":0,"maximum":9999},"start":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"},"end":{"type":"string","pattern":"^([01][0-9]|2[0-3]):[0-5][0-9]$"}}}},"required":["scope","itemId","expectedVersion","item"]}');
insert into ai_unified.schemas values('undo_operation','{"type":"object","additionalProperties":false,"properties":{"scope":{"type":"object","additionalProperties":false,"required":["tripId","requestId"],"properties":{"tripId":{"type":"string","format":"uuid"},"requestId":{"type":"string","minLength":1,"maxLength":128},"expectedVersion":{"type":"integer","minimum":0,"maximum":2147483647}}},"operationId":{"type":"string","format":"uuid"}},"required":["scope","operationId"]}');
create function public.ai_unified_operation(p_action text,p_grant uuid default null,p_operation text default null,p_input jsonb default null,p_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g ai_connect.grants; c ai_connect.clients; o ai_unified.operations; original ai_unified.operations; ch record;
 tid uuid; rid uuid; pid uuid; rev bigint; req text; schema jsonb; v jsonb; b jsonb; f jsonb; l jsonb; r jsonb; old jsonb; fresh jsonb; cols text; settings jsonb; first_day int; stop jsonb; stops jsonb:='[]'; version bigint; collaboration boolean;
begin
 if not public.app_is_active_member() or not public.ai_unified_member_active(app_import.uid(),public.app_current_member_id()) then raise exception 'MEMBER_REQUIRED';end if;
 if p_action not in ('execute','read','confirm') or p_action is null then raise exception 'INVALID_INPUT';end if;
 if p_action<>'execute' then
  select * into o from ai_unified.operations where id=p_id and actor=app_import.uid() and member_id=public.app_current_member_id();
  if not found then raise exception 'NOT_FOUND';end if;
  p_grant:=o.grant_id;p_operation:=o.operation;p_input:=o.input;
 end if;
 select * into g from ai_connect.grants where id=p_grant and user_id=app_import.uid() and member_id=public.app_current_member_id() for share;
 select * into c from ai_connect.clients where id=g.client_id for share;
 if g.id is null or g.revoked_at is not null or g.expires_at<=clock_timestamp() or c.id is null or not c.enabled then raise exception 'FORBIDDEN';end if;
 if not p_operation=any(g.operations) or g.write_mode='read_only' then raise exception 'FORBIDDEN';end if;
 select s.schema into schema from ai_unified.schemas s where operation=p_operation;
 if schema is null then raise exception 'INVALID_INPUT';end if;
 perform ai_unified.validate(schema,p_input);
 tid:=(p_input#>>'{scope,tripId}')::uuid;
 req:=coalesce(p_input->>'requestId',p_input#>>'{scope,requestId}');
 -- Client-independent trip serialization + per-client request serialization.
 if tid is not null then
  perform pg_advisory_xact_lock(hashtextextended(tid::text,707));
  perform 1 from public.trips where id=tid for update;
  collaboration:=p_operation in ('assign_owner','claim_owner','set_planner','set_booking_status')
   or (p_operation='undo_operation' and exists(select 1 from ai_unified.operations x where x.id=(p_input->>'operationId')::uuid and x.trip_id=tid and x.actor=g.user_id and x.client_id=g.client_id and x.result ? 'history_id'));
  -- Mates access is intentionally distinct from source/planning edit authority on legacy trips.
  if collaboration and tid=any(public.ai_connect_effective_trips(g.id)) then perform public.app_mates_read(tid);end if;
  if not tid=any(public.ai_connect_effective_trips(g.id)) or (not collaboration and (not public.travel_can_edit(tid) or not public.app_trip_writable(tid))) then
   -- Exact replay of this client's own completed create-trip undo is still a receipt lookup.
   if p_operation<>'undo_operation' or tid=any(g.excluded_trip_ids) or (g.grant_mode='trips' and not tid=any(g.trip_ids)) or exists(select 1 from public.trips where id=tid) or not exists(select 1 from ai_unified.operations x where x.grant_id=g.id and x.actor=g.user_id and x.client_id=g.client_id and x.request_id=req and x.operation=p_operation and x.input=p_input and x.status='applied' and x.result->'tripRemoved'='true'::jsonb) then raise exception 'NOT_FOUND';end if;
  end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(g.user_id::text||g.client_id::text||req,707));
 select * into o from ai_unified.operations where actor=g.user_id and client_id=g.client_id and request_id=req for update;
 if found and (o.operation<>p_operation or o.input<>p_input) then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
 if o.id is null then
  insert into ai_unified.operations(grant_id,actor,client_id,member_id,trip_id,operation,request_id,input,trip_revision)
   values(g.id,g.user_id,g.client_id,g.member_id,tid,p_operation,req,p_input,coalesce((select revision from ai_unified.revisions where trip_id=tid),0)) returning * into o;
 end if;
 if o.result is not null then return o.result;end if;
 if o.grant_id<>g.id then update ai_unified.operations set grant_id=g.id where id=o.id returning * into o;end if;
 if p_action='read' or (p_action='execute' and g.write_mode='propose') then
  return jsonb_build_object('status','pending','authorizationId',o.id,'operation',o.operation,'tripId',o.trip_id,'content',o.input,'expiresAt',o.expires_at);
 end if;
 if o.expires_at<=clock_timestamp() then raise exception 'RECONFIRM_REQUIRED';end if;
 select revision into rev from ai_unified.revisions where trip_id=tid for update;
 if p_action='confirm' and tid is not null and o.trip_revision is distinct from coalesce(rev,0) then raise exception 'RECONFIRM_REQUIRED';end if;
 if p_input#>>'{scope,expectedVersion}' is not null and (p_input#>>'{scope,expectedVersion}')::bigint<>coalesce(rev,0) then raise exception 'VERSION_CONFLICT';end if;
 update ai_unified.operations set status='running' where id=o.id;
 perform set_config('ai_unified.operation',o.id::text,true);
 if p_operation in ('create_trip','add_flight','add_lodging') then
  if p_operation='create_trip' and ((p_input ? 'flights' and not 'add_flight'=any(g.operations)) or (p_input ? 'lodgings' and not 'add_lodging'=any(g.operations))) then raise exception 'FORBIDDEN';end if;
  -- Reuse validation, restricted booking writer, automatic participants and its exact retry receipt.
  v:=public.ai_create_proposal('prepare',p_grant=>g.id,p_operation=>p_operation,p_input=>p_input #- '{scope,expectedVersion}');
  select gr.id into pid from public.groups gr where gr.id in(select public.app_member_group_ids()) order by (select count(*)=1 from public.group_members gm where gm.group_id=gr.id) desc,gr.id limit 1;
  if p_operation='create_trip' and pid is null then raise exception 'NO_ELIGIBLE_GROUP';end if;
  v:=public.ai_create_proposal('confirm',p_id=>(v->>'id')::uuid,p_hash=>v->>'hash',p_version=>(v->>'version')::integer,p_group=>pid);
  r:=v->'result';tid:=(r->>'tripId')::uuid;
 elsif p_operation in ('update_flight','update_lodging') then
  rid:=(p_input->>'itemId')::uuid;
  -- The App booking RPC enforces source row CAS and keeps the shared projection in sync.
  if p_operation='update_flight' then
   f:=p_input->'flight';
   perform ai_create.validate_input('add_flight',jsonb_build_object('scope',(p_input->'scope')-'expectedVersion','flight',f));
   b:=jsonb_build_object('trip_id',tid,'flight_no',f->>'flightNumber','dep_airport',f#>>'{departure,airport}','arr_airport',f#>>'{arrival,airport}','dep_terminal',f#>>'{departure,terminal}','arr_terminal',f#>>'{arrival,terminal}','dep_local',(f#>>'{departure,date}')||'T'||(f#>>'{departure,time}'),'dep_tz',f#>>'{departure,timezone}','arr_local',(f#>>'{arrival,date}')||'T'||(f#>>'{arrival,time}'),'arr_tz',f#>>'{arrival,timezone}');
   select to_jsonb(t) into old from public.flight_segments t where id=rid and trip_id=tid for update;
  else
   l:=p_input->'lodging';
   perform ai_create.validate_input('add_lodging',jsonb_build_object('scope',(p_input->'scope')-'expectedVersion','lodging',l));
   b:=jsonb_build_object('trip_id',tid,'name',l->>'name','address',l->>'address','map_url',l->>'url','check_in_local',(l->>'checkIn')||'T00:00:00','check_out_local',(l->>'checkOut')||'T00:00:00','tz',l->>'timezone');
   select to_jsonb(t) into old from public.lodging_stays t where id=rid and trip_id=tid for update;
  end if;
  if old is null then
   v:=public.app_mates_read(tid);
   select value into b from jsonb_array_elements(v->'items') where value->>'id'=rid::text and value->>'kind'=case when p_operation='update_flight' then 'flight' else 'lodging' end;
   if b is null then raise exception 'NOT_FOUND';end if;
   if (b->>'version')::int<>(p_input->>'expectedVersion')::int then raise exception 'VERSION_CONFLICT';end if;
   if p_operation='update_flight' then
    fresh:=jsonb_strip_nulls(jsonb_build_object('name',f->>'flightNumber','flight_no',f->>'flightNumber','dep_airport',f#>>'{departure,airport}','arr_airport',f#>>'{arrival,airport}','dep_terminal',f#>>'{departure,terminal}','arr_terminal',f#>>'{arrival,terminal}','dep_local',(f#>>'{departure,date}')||'T'||(f#>>'{departure,time}'),'arr_local',(f#>>'{arrival,date}')||'T'||(f#>>'{arrival,time}'),'dep_tz',f#>>'{departure,timezone}','arr_tz',f#>>'{arrival,timezone}'));
   else
    fresh:=jsonb_strip_nulls(jsonb_build_object('name',l->>'name','address',l->>'address','check_in',l->>'checkIn','check_out',l->>'checkOut','website_url',l->>'url'));
   end if;
   r:=public.app_mates_write(tid,rid,(p_input->>'expectedVersion')::int,o.id,'manual',jsonb_build_object('kind',b->'kind','summary',fresh,'status',case when coalesce(f->>'status',l->>'status')='confirmed' then 'booked' else 'pending' end,'assignee',b->'assignee'),true);
   r:=r||jsonb_build_object('before',v-'history'-'invites','after',public.app_mates_read(tid)-'history'-'invites');
  else
   if (old->>'version')::int<>(p_input->>'expectedVersion')::int then raise exception 'VERSION_CONFLICT';end if;
   r:=public.app_save_travel_booking(case when p_operation='update_flight' then 'flight' else 'stay' end,rid,(p_input->>'expectedVersion')::int,b,public.app_travel_booking_members(case when p_operation='update_flight' then 'flight' else 'stay' end,rid));
   -- Update only this actor's linked reservation marker; private wallet contents stay private.
   update public.wallet_items set reservation_status=case when coalesce(f->>'status',l->>'status')='confirmed' then 'reserved' else 'draft' end where trip_id=tid and ref_id=rid and created_by=g.member_id and ref_type=case when p_operation='update_flight' then 'flight_segment' else 'lodging_stay' end;
   r:=jsonb_build_object('id',r->'id','version',r->'version');
  end if;
 elsif p_operation in ('assign_owner','claim_owner','set_planner','set_booking_status') then
  v:=public.app_mates_read(tid);old:=v;
  if p_operation='set_planner' then
   r:=public.app_mates_planner(tid,(p_input->>'memberId')::uuid,(p_input->>'expectedVersion')::int,o.id);
  else
   select value into b from jsonb_array_elements(v->'items') where value->>'id'=p_input->>'itemId';
   if b is null then raise exception 'NOT_FOUND';end if;
   if (b->>'version')::int<>(p_input->>'expectedVersion')::int then raise exception 'VERSION_CONFLICT';end if;
   b:=jsonb_build_object('kind',b->'kind','summary',b->'summary','status',b->'status','assignee',case when p_operation='claim_owner' then to_jsonb(g.member_id) when p_operation='assign_owner' then p_input->'memberId' else b->'assignee' end);
   if p_operation='set_booking_status' then b:=jsonb_set(b,'{status}',p_input->'status');end if;
   r:=public.app_mates_write(tid,(p_input->>'itemId')::uuid,(p_input->>'expectedVersion')::int,o.id,'manual',b,true);
  end if;
  r:=r||jsonb_build_object('before',old-'history'-'invites','after',public.app_mates_read(tid)-'history'-'invites');
 elsif p_operation='add_candidates' then
  if (select count(*) from jsonb_array_elements_text(p_input->'selectedRefs'))<>(select count(distinct value) from jsonb_array_elements_text(p_input->'selectedRefs'))
   or (select count(*) from jsonb_array_elements(p_input->'candidates'))<>(select count(distinct value->>'clientRef') from jsonb_array_elements(p_input->'candidates'))
   or exists(select 1 from jsonb_array_elements_text(p_input->'selectedRefs') x where not exists(select 1 from jsonb_array_elements(p_input->'candidates') y where y->>'clientRef'=x)) then raise exception 'INVALID_INPUT';end if;
  r:=jsonb_build_object('createdIds','[]'::jsonb);
  for v in select value from jsonb_array_elements(p_input->'candidates') where p_input->'selectedRefs' ? (value->>'clientRef') loop
   if not app_pretrip.candidate_allowed(tid,v->>'category') then raise exception 'CANDIDATE_INVALID';end if;
   insert into public.trip_bucket_list(trip_id,title,category,intent,import_data) values(tid,v->>'name',v->>'category','discuss',jsonb_build_object('source','unified_ai','clientRef',v->>'clientRef')) returning id into rid;
   r:=jsonb_set(r,'{createdIds}',r->'createdIds'||to_jsonb(rid));
  end loop;
 elsif p_operation='create_plan_draft' then
  if p_input->'active'<>'false'::jsonb then raise exception 'INVALID_INPUT';end if;
  settings:=public.app_destinations_read(tid);first_day:=case when (settings->>'day_zero')::boolean then 0 else 1 end;
  if settings->'day_zero' is null then raise exception 'DRAFT_SETTINGS_UNAVAILABLE';end if;
  if (select count(*) from public.trip_plans where trip_id=tid)>=3 then raise exception 'PLAN_LIMIT';end if;
  for stop in select value from jsonb_array_elements(p_input->'placements') loop
   select to_jsonb(t) into b from public.trips t where id=tid;
   if (b->>'start_date')::date is null or (b->>'end_date')::date is null then raise exception 'DRAFT_SETTINGS_UNAVAILABLE';end if;
   if (stop->>'day')::int<first_day or (b->>'start_date')::date+(stop->>'day')::int-first_day>(b->>'end_date')::date then raise exception 'DATE_OUT_OF_RANGE';end if;
   if stop->>'start'>=stop->>'end' then raise exception 'DRAFT_INVALID_STOP';end if;
   if exists(select 1 from jsonb_array_elements(stops) s where s->>'day'=stop->>'day' and s->>'start'<stop->>'end' and stop->>'start'<s->>'end') then raise exception 'DRAFT_TIME_CONFLICT';end if;
   select title into req from public.trip_bucket_list where id=(stop->>'candidateId')::uuid and trip_id=tid and deleted_at is null;
   if not found then raise exception 'DRAFT_CANDIDATE_FORBIDDEN';end if;
   stops:=stops||jsonb_build_array(stop||jsonb_build_object('name',req));
  end loop;
  insert into public.trip_plans(trip_id,name,import_data) values(tid,p_input->>'name','{"active":false,"source":"unified_ai"}') returning id into pid;
  r:=jsonb_build_object('draftId',pid,'createdIds',jsonb_build_array(pid));
  for stop in select value from jsonb_array_elements(stops) loop
   insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,location,start_time,end_time,item_type)
    values(tid,pid,(stop->>'candidateId')::uuid,(stop->>'day')::int,stop->>'name',(stop->>'start')::time,(stop->>'end')::time,'activity') returning id into rid;
   r:=jsonb_set(r,'{createdIds}',r->'createdIds'||to_jsonb(rid));
  end loop;
 elsif p_operation in ('add_itinerary_item','update_itinerary_item') then
  v:=p_input->'item';
  select to_jsonb(t) into b from public.trips t where id=tid;
  settings:=public.app_destinations_read(tid);first_day:=case when (settings->>'day_zero')::boolean then 0 else 1 end;
  if v->>'start'>=v->>'end' then raise exception 'INVALID_INPUT';end if;
  if (v->>'day')::int<first_day or (b->>'start_date')::date+(v->>'day')::int-first_day>(b->>'end_date')::date then raise exception 'DATE_OUT_OF_RANGE';end if;
  if p_operation='add_itinerary_item' then
   insert into public.trip_itinerary(trip_id,plan_id,day,location,start_time,end_time,item_type) values(tid,(b->>'active_plan_id')::uuid,(v->>'day')::int,v->>'name',(v->>'start')::time,(v->>'end')::time,'activity') returning id,import_revision into rid,version;
  else
   rid:=(p_input->>'itemId')::uuid;
   select to_jsonb(t) into old from public.trip_itinerary t where id=rid and trip_id=tid for update;
   if old is null or (old->>'import_revision')::bigint<>(p_input->>'expectedVersion')::bigint then raise exception 'VERSION_CONFLICT';end if;
   update public.trip_itinerary set day=(v->>'day')::int,location=v->>'name',start_time=(v->>'start')::time,end_time=(v->>'end')::time where id=rid returning import_revision into version;
  end if;
  r:=jsonb_build_object('id',rid,'version',version);
 elsif p_operation='undo_operation' then
  select * into original from ai_unified.operations where id=(p_input->>'operationId')::uuid and actor=g.user_id and client_id=g.client_id and trip_id=tid and status='applied' for update;
  if not found or original.operation='undo_operation' or exists(select 1 from ai_unified.operations where undo_of=original.id) then raise exception 'UNDO_REFUSED';end if;
  if original.result ? 'history_id' then
   v:=public.app_mates_read(tid);
   begin
    r:=public.app_mates_undo(tid,(original.result->>'history_id')::uuid,o.id);
   exception when serialization_failure then
    if sqlerrm='MATES_CONFLICT' then raise exception 'UNDO_CONFLICT';end if;
    raise;
   end;
   r:=r||jsonb_build_object('before',v-'history'-'invites','after',public.app_mates_read(tid)-'history'-'invites');
  else
   if original.trip_revision is distinct from coalesce(rev,0) then raise exception 'UNDO_CONFLICT';end if;
   if original.operation in ('create_trip','add_flight','add_lodging','update_flight','update_lodging') then
    fresh:=null;
    begin
     v:=public.app_mates_read(tid);fresh:=jsonb_build_object('items',v->'items','planner',v->'planner');
    exception when others then if sqlerrm<>'MATES_FORBIDDEN' then raise;end if;end;
    if original.shared_snapshot is distinct from fresh then raise exception 'UNDO_CONFLICT';end if;
   end if;
   -- Verify every snapshot before touching any row. Global trip revision is deliberately conservative.
   for ch in select * from ai_unified.changes where operation_id=original.id order by seq desc loop
    execute format('select to_jsonb(t) from public.%I t where id=$1 for update',ch.table_name) into fresh using ch.row_id;
    if fresh is distinct from ch.after_data then raise exception 'UNDO_CONFLICT';end if;
   end loop;
   -- 08 owns source-linked projections. Clean only after all revision/row guards passed.
   if original.operation in ('create_trip','add_flight','add_lodging','update_flight','update_lodging') and to_regprocedure('app_mates.unified_undo_cleanup(uuid,uuid)') is not null then
    execute 'select app_mates.unified_undo_cleanup($1,$2)' using tid,original.id;
   end if;
   for ch in select * from ai_unified.changes where operation_id=original.id order by seq desc loop
    if ch.before_data is null then
     if ch.table_name='trips' and original.operation='create_trip' then delete from public.trip_participants where trip_id=tid and member_id=g.member_id;end if;
     if ch.table_name in ('flight_segments','lodging_stays') then delete from public.travel_timeline_refs where trip_id=tid and ref_id=ch.row_id and ref_type=case when ch.table_name='flight_segments' then 'flight_segment' else 'lodging_stay' end;end if;
     execute format('delete from public.%I where id=$1',ch.table_name) using ch.row_id;
    elsif ch.after_data is null then raise exception 'UNDO_REFUSED';
    else
     select string_agg(format('%I=r.%I',key,key),',') into cols from jsonb_object_keys(ch.before_data) key where ch.before_data->key is distinct from ch.after_data->key and key not in ('id','trip_id','created_by','created_at','version','updated_at','import_revision','organizer_member_id','group_id');
     if cols is not null then execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I,$1) r where t.id=$2',ch.table_name,cols,ch.table_name) using ch.before_data,ch.row_id;end if;
    end if;
   end loop;
   r:=jsonb_build_object('undoneOperationId',original.id,'tripRemoved',original.operation='create_trip');
  end if;
  update ai_unified.operations set undo_of=original.id where id=o.id;
 else raise exception 'INVALID_INPUT';end if;
 fresh:=null;
 if p_operation in ('create_trip','add_flight','add_lodging','update_flight','update_lodging') and not r ? 'history_id' then
  begin
   v:=public.app_mates_read(tid);fresh:=jsonb_build_object('items',v->'items','planner',v->'planner');
  exception when others then if sqlerrm<>'MATES_FORBIDDEN' then raise;end if;end;
 end if;
 perform set_config('ai_unified.operation','',true);
 select revision into rev from ai_unified.revisions where trip_id=tid;
 r:=coalesce(r,'{}'::jsonb)||jsonb_build_object('status','applied','operationId',o.id,'tripId',tid,'operation',p_operation,'tripVersion',coalesce(rev,0));
 update ai_unified.operations set status='applied',trip_id=tid,result=r,shared_snapshot=fresh,trip_revision=coalesce(rev,0) where id=o.id;
 return r;
end $$;
-- Public activity must use the same privacy projection as source-linked summaries.
create function ai_unified.public_row(p_table text,p_row jsonb) returns jsonb
language plpgsql stable set search_path='' as $$ declare r jsonb;s jsonb;k text;begin
 if p_row is null then return null;end if;
 select jsonb_object_agg(key,value) into r from jsonb_each(p_row) where key=any(array['id','name','title','category','location','day','start_time','end_time','start_date','end_date','version','import_revision','flight_no','dep_airport','arr_airport','dep_local','arr_local','dep_tz','arr_tz','address','check_in_local','check_out_local','tz']);
 if p_table in ('flight_segments','lodging_stays') and to_regprocedure('app_mates.source_summary(text,jsonb)') is not null then
  execute 'select app_mates.source_summary($1,$2)' into s using case when p_table='flight_segments' then 'flight' else 'lodging' end,p_row;
  for k in select jsonb_object_keys(r) loop
   if s ? k then r:=jsonb_set(r,array[k],s->k);end if;
  end loop;
 end if;
 return r;
end $$;
-- Planning snapshots follow the App planning gate; private tables have no projection.
create function ai_unified.activity_visible(p_trip uuid,p_table text,p_row jsonb) returns boolean
language sql stable set search_path='' as $$
 select case
 when p_table='wallet_items' then false
 when p_table='trip_bucket_list' then app_pretrip.candidate_allowed(p_trip,p_row->>'category')
 when p_table='trip_plans' then app_pretrip.enabled(p_trip)
 when p_table='trip_itinerary' then app_pretrip.enabled(p_trip) or (p_row->>'plan_id') is null or (p_row->>'plan_id')=(select active_plan_id::text from public.trips where id=p_trip)
 else p_table in ('trips','flight_segments','lodging_stays') end
$$;
create function public.ai_unified_activity(p_grant uuid,p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g ai_connect.grants;begin
 select * into g from ai_connect.grants where id=p_grant and user_id=app_import.uid() and member_id=public.app_current_member_id() and revoked_at is null and expires_at>clock_timestamp();
 if g.id is null or not g.unified_activity or not 'list_activity'=any(g.operations) or not public.app_is_active_member() or not exists(select 1 from ai_connect.clients where id=g.client_id and enabled) or (not p_trip=any(public.ai_connect_effective_trips(g.id)) and (p_trip=any(g.excluded_trip_ids) or (g.grant_mode='trips' and not p_trip=any(g.trip_ids)) or exists(select 1 from public.trips where id=p_trip) or not exists(select 1 from ai_unified.operations x where x.grant_id=g.id and x.actor=g.user_id and x.client_id=g.client_id and x.trip_id=p_trip and x.result->'tripRemoved'='true'::jsonb))) then raise exception 'NOT_FOUND';end if;
 if exists(select 1 from public.trips where id=p_trip) and public.app_trip_role(p_trip) not in ('organizer','participant') then raise exception 'FORBIDDEN';end if;
 return jsonb_build_object('tripVersion',coalesce((select revision from ai_unified.revisions where trip_id=p_trip),0),'items',coalesce((select jsonb_agg(x.item order by x.created_at desc) from (
 select o.created_at,jsonb_build_object('operationId',o.id,'operation',o.operation,'actor',jsonb_build_object('userId',o.actor,'clientId',o.client_id),'createdAt',o.created_at,'status',o.status,'undoOf',o.undo_of,
 'undoable',o.actor=g.user_id and o.client_id=g.client_id and o.operation<>'undo_operation' and not exists(select 1 from ai_unified.operations u where u.undo_of=o.id),
 'changes',coalesce((select jsonb_agg(jsonb_build_object('table',ch.table_name,'id',ch.row_id,'before',ai_unified.public_row(ch.table_name,ch.before_data),'after',ai_unified.public_row(ch.table_name,ch.after_data)) order by ch.seq) from ai_unified.changes ch where ch.operation_id=o.id and ai_unified.activity_visible(p_trip,ch.table_name,coalesce(ch.after_data,ch.before_data))),'[]'::jsonb),
 'collaboration',case when o.result ? 'history_id' then jsonb_build_object('before',o.result->'before','after',o.result->'after') end) item
 from ai_unified.operations o where o.trip_id=p_trip and o.status='applied' order by o.created_at desc limit 100) x),'[]'::jsonb));
end $$;
create or replace function public.ai_connect_proposals_supported() returns text[] language sql stable security definer set search_path='' as $$
 select array['create_trip','add_flight','add_lodging','add_expense','propose_shared_update','add_candidates','create_plan_draft','update_flight','update_lodging','assign_owner','claim_owner','set_planner','set_booking_status','add_itinerary_item','update_itinerary_item','undo_operation']::text[]
$$;
-- Tables and internal routines are never an external API.
grant all on all tables in schema ai_unified to ai_unified_writer;
grant usage,select on all sequences in schema ai_unified to ai_unified_writer;
revoke all on all tables in schema ai_unified from public,anon,authenticated,ai_connect_broker;
grant execute on function app_pretrip.enabled(uuid),app_pretrip.candidate_allowed(uuid,text) to ai_unified_writer;
grant execute on function app_import.payload(public.trip_bucket_list) to ai_unified_writer;
grant execute on function ai_create.validate_input(text,jsonb) to ai_unified_writer;
grant usage on schema ai_create to ai_unified_writer;
do $$ declare r record;begin
 for r in select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='ai_unified' and p.proname not in ('dependency_trip','install_dependency_guards')) or (n.nspname='public' and p.proname in ('ai_unified_operation','ai_unified_activity','ai_unified_member_active')) or (n.nspname='public' and p.proname='ai_connect_authorize' and p.pronargs=10) loop
 execute 'grant create on schema public,ai_unified to ai_unified_writer';
 execute format('alter function %s owner to ai_unified_writer',r.sig);
 execute format('revoke all on function %s from public,anon,authenticated,ai_connect_broker',r.sig);
 end loop;
end $$;
grant execute on function public.ai_unified_operation(text,uuid,text,jsonb,uuid),public.ai_unified_activity(uuid,uuid),public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text,text,uuid[],text) to authenticated;
grant execute on function public.ai_unified_member_active(uuid,uuid) to ai_connect_broker;
revoke create on schema public,ai_unified from ai_unified_writer;
create table ai_unified.production_v1(version integer primary key check(version=1));
insert into ai_unified.production_v1 values(1);
revoke all on ai_unified.production_v1 from public,anon,authenticated,ai_connect_broker;
notify pgrst,'reload schema';
$install$;
end $migration$;
commit;
