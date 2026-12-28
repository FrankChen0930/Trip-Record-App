-- Stage 1. Apply after 01-03. AI Import remains disabled.
begin;
do $migration$ begin
 if to_regclass('ai_create.production_v1') is not null then return; end if;
 if to_regnamespace('ai_create') is not null then raise exception 'UNRECOGNIZED_AI_SCHEMA'; end if;
 execute $install$
create schema ai_create;
revoke all on schema ai_create from public,anon,authenticated,ai_connect_broker;
create role ai_create_writer nologin nosuperuser nobypassrls noinherit;
grant ai_create_writer to current_user with inherit true,set true;
grant usage on schema public,ai_create,ai_connect,app_import to ai_create_writer;
grant execute on function app_import.uid(),public.app_current_member_id(),public.app_is_active_member(),public.app_member_group_ids(),public.app_can_read_trip(uuid),public.travel_can_edit(uuid),public.app_trip_summaries(),public.app_save_travel_booking(text,uuid,integer,jsonb,uuid[]) to ai_create_writer;
create table ai_create.function_baseline as select p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,p.proacl acl
 from pg_proc p where p.oid in ('public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text)'::regprocedure,'public.ai_connect_connections()'::regprocedure,'public.ai_connect_revoke(uuid)'::regprocedure,'public.ai_connect_proposal(text,uuid,uuid,uuid,text,jsonb,jsonb)'::regprocedure,'public.ai_connect_assert_proposal(uuid,uuid)'::regprocedure);
-- Apply the App's existing trip guard to the narrow writer too. Preserve its exact definition.
create table ai_create.trip_guard_baseline as select pg_get_functiondef('app_phase1.trip_guard()'::regprocedure) definition;
revoke all on ai_create.trip_guard_baseline from public,anon,authenticated;
do $$ declare def text;begin
 select definition into def from ai_create.trip_guard_baseline;
 if position('if current_user=''authenticated'' then' in def)=0 then raise exception 'TRIP_GUARD_DRIFT';end if;
 execute replace(def,'if current_user=''authenticated'' then','if current_user in (''authenticated'',''ai_create_writer'') then');
end $$;
create table ai_create.policy_baseline as select pg_get_expr(polwithcheck,polrelid) expression from pg_policy where polrelid='ai_connect.proposals'::regclass and polname='proposal_insert';
create table ai_create.constraint_baseline as select conname,pg_get_constraintdef(oid) definition from pg_constraint where conrelid='ai_connect.grants'::regclass and contype='c';
revoke all on ai_create.function_baseline,ai_create.constraint_baseline,ai_create.policy_baseline from public,anon,authenticated;
do $$ declare c record; begin
 for c in select conname from ai_create.constraint_baseline where definition like '%cardinality(trip_ids)%' or definition like '%operations%' or definition like '%version = 1%' loop
 execute format('alter table ai_connect.grants drop constraint %I',c.conname);end loop;
end $$;
alter table ai_connect.grants add column grant_mode text not null default 'trips' check(grant_mode in ('trips','created','accessible')),
 add column excluded_trip_ids uuid[] not null default '{}' check(cardinality(excluded_trip_ids)<=50),
 add constraint ai_create_trips check(cardinality(trip_ids) between 0 and 50),
 add constraint ai_create_operations check(cardinality(operations) between 1 and 12 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging']::text[]),
 add constraint ai_create_version check(version>0);
-- Pending is represented by a non-null infinity revocation, so all 01-03 guards
-- refuse it too. Neither broker nor users may manufacture that marker via UPDATE.
alter policy broker_grants on ai_connect.grants with check(revoked_at is not null and revoked_at<>'infinity'::timestamptz);
alter policy grant_revoke on ai_connect.grants with check(user_id=auth.uid() and revoked_at is not null and revoked_at<>'infinity'::timestamptz);
-- Consent is only minted by the validated RPC; broker still cannot insert grants.
revoke insert on ai_connect.grants,ai_connect.codes from authenticated;
grant select,insert,update on ai_connect.grants to ai_create_writer;
grant select,insert on ai_connect.codes to ai_create_writer;
grant select on ai_connect.clients to ai_create_writer;
grant update(enabled) on ai_connect.clients to ai_create_writer;
create policy create_grants on ai_connect.grants to ai_create_writer using(user_id=app_import.uid()) with check(user_id=app_import.uid());
create policy create_codes on ai_connect.codes to ai_create_writer using(exists(select 1 from ai_connect.grants g where g.id=grant_id and g.user_id=app_import.uid())) with check(exists(select 1 from ai_connect.grants g where g.id=grant_id and g.user_id=app_import.uid()));
create policy create_clients on ai_connect.clients to ai_create_writer using(true) with check(not enabled);
grant select on public.trips,public.groups,public.group_members to ai_create_writer;
-- Same read predicate and INSERT eligibility used by the App's phase1 trip policies.
create policy ai_create_read on public.trips for select to ai_create_writer using(public.app_is_active_member() and (organizer_member_id=public.app_current_member_id() or public.app_can_read_trip(id)));
grant update(name) on public.trips to ai_create_writer;
create policy ai_create_lock on public.trips for update to ai_create_writer using(public.app_can_read_trip(id)) with check(false);
create policy ai_create_insert on public.trips for insert to ai_create_writer with check(public.app_is_active_member() and group_id in(select public.app_member_group_ids()) and organizer_member_id=public.app_current_member_id() and not legacy_eligible and not legacy_group_edit);
grant insert(id,name,start_date,end_date,start_timezone,end_timezone,group_id,organizer_member_id,visibility,base_currency) on public.trips to ai_create_writer;
create policy ai_create_groups on public.groups for select to ai_create_writer using(id in(select public.app_member_group_ids()));
create policy ai_create_group_members on public.group_members for select to ai_create_writer using(group_id in(select public.app_member_group_ids()));
create table ai_create.proposals (
 id uuid primary key default gen_random_uuid(),grant_id uuid not null references ai_connect.grants,
 actor uuid not null,client_id uuid not null references ai_connect.clients,member uuid not null,operation text not null check(operation in ('create_trip','add_flight','add_lodging')),
 request_id text not null check(length(request_id) between 1 and 128),trip_id uuid,
 content jsonb not null,content_hash text not null,version integer not null default 1,
 trip_version integer,expires_at timestamptz not null default now()+interval '30 minutes',result jsonb,
 unique(actor,client_id,operation,request_id)
);
alter table ai_create.proposals enable row level security;
alter table ai_create.proposals force row level security;
revoke all on ai_create.proposals from public,anon,authenticated,ai_connect_broker;
grant select,insert,update on ai_create.proposals to ai_create_writer;
create policy owner on ai_create.proposals to ai_create_writer using(actor=app_import.uid()) with check(actor=app_import.uid());
create function public.ai_connect_effective_trips(p_grant uuid) returns uuid[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(t.id order by t.id),'{}'::uuid[]) from public.trips t join ai_connect.grants g on g.id=p_grant
 where g.user_id=app_import.uid() and g.member_id=public.app_current_member_id() and g.revoked_at is null and g.expires_at>now()
 and not t.id=any(g.excluded_trip_ids) and public.app_can_read_trip(t.id)
 and (g.grant_mode='accessible' or (g.grant_mode='created' and t.organizer_member_id=g.member_id) or (g.grant_mode='trips' and t.id=any(g.trip_ids)))
$$;
create function public.ai_connect_authorize(p_client uuid,p_trips uuid[],p_operations text[],p_resource text,p_hash text,p_redirect text,p_challenge text,p_mode text,p_excluded uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$ declare gid uuid; begin
 if not public.app_is_active_member() or p_mode is null or p_mode not in ('trips','created','accessible') or p_trips is null or p_excluded is null or p_operations is null
 or exists(select 1 from unnest(p_trips||p_excluded) tid where not public.app_can_read_trip(tid))
 or not exists(select 1 from ai_connect.clients where id=p_client and enabled and p_redirect=any(redirect_uris)) then raise exception 'CONSENT_REFUSED';end if;
 -- Serializes reconsent for this user/client; cancel never reaches this transaction.
 perform pg_advisory_xact_lock(hashtextextended(app_import.uid()::text||p_client::text,0));
 insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode,excluded_trip_ids,revoked_at)
 values(p_client,app_import.uid(),public.app_current_member_id(),p_trips,p_operations,p_resource,p_mode,p_excluded,'infinity') returning id into gid;
 insert into ai_connect.codes(hash,grant_id,redirect_uri,challenge) values(p_hash,gid,p_redirect,p_challenge);
 -- Infinity is the pending marker: every existing authorization guard refuses it.
 -- Only the broker activation RPC can clear it after a validated code exchange.
 return gid;
end $$;
-- Narrow activation capability: no direct broker privilege to clear revocations or edit grants.
create function public.ai_connect_activate(p_hash text) returns void
language plpgsql security definer set search_path='' as $$ declare g ai_connect.grants; begin
 perform pg_advisory_xact_lock(hashtextextended(gr.user_id::text||gr.client_id::text,0)) from ai_connect.grants gr join ai_connect.codes c on c.grant_id=gr.id where c.hash=p_hash;
 select gr.* into g from ai_connect.grants gr join ai_connect.codes c on c.grant_id=gr.id
 where c.hash=p_hash and c.used and c.expires_at>now() and gr.expires_at>now() and gr.revoked_at='infinity'::timestamptz
 and exists(select 1 from ai_connect.clients cl where cl.id=gr.client_id and cl.enabled) for update of gr;
 if not found then raise exception 'ACTIVATION_REFUSED';end if;
 update ai_connect.grants set revoked_at=now() where user_id=g.user_id and client_id=g.client_id and id<>g.id and revoked_at is null;
 update ai_connect.grants set revoked_at=null where id=g.id;
end $$;
revoke all on function public.ai_connect_activate(text) from public,anon,authenticated;
grant execute on function public.ai_connect_activate(text) to ai_connect_broker;
-- No request JWT is present during exchange; the owner has only authorization-table ACLs.
create role ai_connect_activator nologin nosuperuser nobypassrls noinherit;
grant ai_connect_activator to current_user with inherit true,set true;
grant usage on schema public,ai_connect to ai_connect_activator;
grant select on ai_connect.grants,ai_connect.codes,ai_connect.clients to ai_connect_activator;
grant update(revoked_at) on ai_connect.grants to ai_connect_activator;
create policy activation_grants on ai_connect.grants to ai_connect_activator using(true) with check(true);
create policy activation_codes on ai_connect.codes for select to ai_connect_activator using(true);
create policy activation_clients on ai_connect.clients for select to ai_connect_activator using(true);
grant create on schema public to ai_connect_activator;
alter function public.ai_connect_activate(text) owner to ai_connect_activator;
revoke create on schema public from ai_connect_activator;
create or replace function public.ai_connect_revoke(p_grant uuid) returns boolean language plpgsql security invoker set search_path='' as $$ begin
 update ai_connect.grants set revoked_at=now() where id=p_grant and user_id=auth.uid();return found;
end $$;
create or replace function public.ai_connect_authorize(p_client uuid,p_trips uuid[],p_operations text[],p_resource text,p_hash text,p_redirect text,p_challenge text) returns uuid
language sql security invoker set search_path='' as $$ select public.ai_connect_authorize(p_client,p_trips,p_operations,p_resource,p_hash,p_redirect,p_challenge,'trips','{}') $$;
create function public.ai_connect_adjust(p_grant uuid,p_trips uuid[],p_excluded uuid[]) returns boolean
language plpgsql security definer set search_path='' as $$ begin
 if p_trips is null or p_excluded is null or exists(select 1 from unnest(p_trips||p_excluded) tid where not public.app_can_read_trip(tid)) then raise exception 'CONSENT_REFUSED';end if;
 update ai_connect.grants set trip_ids=p_trips,excluded_trip_ids=p_excluded,version=version+1 where id=p_grant and user_id=app_import.uid() and revoked_at is null and expires_at>now();return found;
end $$;
create or replace function public.ai_connect_connections() returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'client',coalesce(c.name,'已停用的連線'),'mode',g.grant_mode,'trips',g.trip_ids,'exclusions',g.excluded_trip_ids,'operations',g.operations,'expiresAt',g.expires_at,'revokedAt',g.revoked_at) order by g.created_at desc),'[]'::jsonb)
 from ai_connect.grants g left join ai_connect.clients c on c.id=g.client_id where g.user_id=app_import.uid()
$$;
do $$ declare expr text;begin select expression into expr from ai_create.policy_baseline;execute 'alter policy proposal_insert on ai_connect.proposals with check ('||replace(expr,'trip_id = ANY (g.trip_ids)','trip_id = ANY (public.ai_connect_effective_trips(g.id))')||')';end $$;
-- Existing proposal paths keep their checks, now deriving the effective set per request.
do $$ declare f record; begin
 for f in select * from ai_create.function_baseline where signature like '%ai_connect_proposal(%' or signature like '%ai_connect_assert_proposal(%' loop
 execute replace(replace(f.definition,'p.trip_id=any(g.trip_ids)','p.trip_id=any(public.ai_connect_effective_trips(g.id))'),'trip_id=any(g.trip_ids)','trip_id=any(public.ai_connect_effective_trips(g.id))');
 end loop;
end $$;
grant execute on function public.ai_connect_effective_trips(uuid) to ai_connect_proposal_reader;
-- Recursive appendix shape validation at the database boundary, including unknown keys.
create function ai_create.validate(s jsonb,v jsonb) returns void language plpgsql set search_path='' as $$
declare k text; item jsonb; typ text:=s->>'type'; begin
 if v is null or jsonb_typeof(v)='null' then raise exception 'INVALID_INPUT';end if;
 if typ='object' then
  if jsonb_typeof(v)<>'object' then raise exception 'INVALID_INPUT';end if;
  if exists(select 1 from jsonb_array_elements_text(s->'required') r where not v ? r) or exists(select 1 from jsonb_object_keys(v) r where not (s->'properties') ? r) then raise exception 'INVALID_INPUT';end if;
  for k,item in select * from jsonb_each(v) loop perform ai_create.validate(s#>array['properties',k],item);end loop;
 elsif typ='array' then
  if jsonb_typeof(v)<>'array' then raise exception 'INVALID_INPUT';end if;
  if jsonb_array_length(v)<(s->>'minItems')::int or jsonb_array_length(v)>(s->>'maxItems')::int then raise exception 'INVALID_INPUT';end if;
  for item in select value from jsonb_array_elements(v) loop perform ai_create.validate(s->'items',item);end loop;
 elsif typ='string' then
  k:=v#>>'{}';
  if jsonb_typeof(v)<>'string' or length(btrim(k))=0 or length(k)<coalesce((s->>'minLength')::int,0) or length(k)>coalesce((s->>'maxLength')::int,2147483647)
  or (s ? 'pattern' and k !~ (s->>'pattern')) or (s ? 'enum' and not (s->'enum') ? k) then raise exception 'INVALID_INPUT';end if;
  if s->>'format'='date' and (k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(k::date,'YYYY-MM-DD')<>k) then raise exception 'INVALID_INPUT';end if;
  if s->>'format'='uuid' then perform k::uuid;end if;
 elsif typ='integer' then
  if jsonb_typeof(v)<>'number' or (v::text)::numeric<>trunc((v::text)::numeric) or (v::text)::numeric<(s->>'minimum')::numeric or (v::text)::numeric>(s->>'maximum')::numeric then raise exception 'INVALID_INPUT';end if;
 else raise exception 'INVALID_INPUT';end if;
end $$;
create function ai_create.validate_input(op text,i jsonb) returns void language plpgsql set search_path='' as $$
declare schemas jsonb:='{"create_trip": {"type": "object", "properties": {"requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}, "name": {"type": "string", "minLength": 1, "maxLength": 100}, "startDate": {"type": "string", "format": "date"}, "endDate": {"type": "string", "format": "date"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "currency": {"type": "string", "pattern": "^[A-Z]{3}$"}, "travelers": {"type": "integer", "minimum": 1, "maximum": 999}, "flights": {"type": "array", "items": {"type": "object", "properties": {"flightNumber": {"type": "string", "minLength": 1, "maxLength": 16}, "departure": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "arrival": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}}, "required": ["flightNumber", "departure", "arrival", "status"], "additionalProperties": false}, "minItems": 1, "maxItems": 12}, "lodgings": {"type": "array", "items": {"type": "object", "properties": {"name": {"type": "string", "minLength": 1, "maxLength": 150}, "address": {"type": "string", "minLength": 1, "maxLength": 300}, "checkIn": {"type": "string", "format": "date"}, "checkOut": {"type": "string", "format": "date"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}, "url": {"type": "string", "minLength": 1, "maxLength": 1024}}, "required": ["name", "checkIn", "checkOut", "timezone", "status"], "additionalProperties": false}, "minItems": 1, "maxItems": 12}, "note": {"type": "string", "minLength": 1, "maxLength": 500}}, "required": ["requestId", "name", "startDate", "endDate", "timezone"], "additionalProperties": false}, "add_flight": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "flight": {"type": "object", "properties": {"flightNumber": {"type": "string", "minLength": 1, "maxLength": 16}, "departure": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "arrival": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}}, "required": ["flightNumber", "departure", "arrival", "status"], "additionalProperties": false}}, "required": ["scope", "flight"], "additionalProperties": false}, "add_lodging": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "lodging": {"type": "object", "properties": {"name": {"type": "string", "minLength": 1, "maxLength": 150}, "address": {"type": "string", "minLength": 1, "maxLength": 300}, "checkIn": {"type": "string", "format": "date"}, "checkOut": {"type": "string", "format": "date"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}, "url": {"type": "string", "minLength": 1, "maxLength": 1024}}, "required": ["name", "checkIn", "checkOut", "timezone", "status"], "additionalProperties": false}}, "required": ["scope", "lodging"], "additionalProperties": false}}'; f jsonb; l jsonb; e jsonb; dep timestamptz; arr timestamptz; begin
 if not schemas ? op then raise exception 'INVALID_INPUT';end if;
 perform ai_create.validate(schemas->op,i);
 if op='create_trip' then
  if not exists(select 1 from pg_timezone_names where name=i->>'timezone' and (name like '%/%' or name='UTC')) or (i->>'endDate')::date<(i->>'startDate')::date or (i->>'endDate')::date-(i->>'startDate')::date>3660 then raise exception 'INVALID_INPUT';end if;
 end if;
 for f in select value from jsonb_array_elements(coalesce(i->'flights',case when i ? 'flight' then jsonb_build_array(i->'flight') else '[]' end)) loop
  for e in select f->'departure' union all select f->'arrival' loop
   if not exists(select 1 from pg_timezone_names where name=e->>'timezone' and (name like '%/%' or name='UTC')) then raise exception 'INVALID_INPUT';end if;
   if (((e->>'date')||'T'||(e->>'time'))::timestamp at time zone (e->>'timezone')) at time zone (e->>'timezone') <> ((e->>'date')||'T'||(e->>'time'))::timestamp then raise exception 'INVALID_INPUT';end if;
  end loop;
  dep:=((f#>>'{departure,date}')||'T'||(f#>>'{departure,time}'))::timestamp at time zone (f#>>'{departure,timezone}');
  arr:=((f#>>'{arrival,date}')||'T'||(f#>>'{arrival,time}'))::timestamp at time zone (f#>>'{arrival,timezone}');
  if arr<=dep or arr-dep>interval '7 days' then raise exception 'INVALID_INPUT';end if;
 end loop;
 for l in select value from jsonb_array_elements(coalesce(i->'lodgings',case when i ? 'lodging' then jsonb_build_array(i->'lodging') else '[]' end)) loop
  if not exists(select 1 from pg_timezone_names where name=l->>'timezone' and (name like '%/%' or name='UTC')) or (l->>'checkOut')::date<=(l->>'checkIn')::date or (l->>'checkOut')::date-(l->>'checkIn')::date>366
  or (l ? 'url' and l->>'url' !~ '^https?://[^/?#@[:space:]]+([/?#]|$)') then raise exception 'INVALID_INPUT';end if;
 end loop;
end $$;
-- All reads/prepares/confirms lock grant and client before proposal, keeping revocation atomic.
create function public.ai_create_proposal(p_action text,p_id uuid default null,p_grant uuid default null,p_operation text default null,p_input jsonb default null,p_hash text default null,p_version integer default null,p_group uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g ai_connect.grants; c ai_connect.clients; p ai_create.proposals; tid uuid; req text; digest text; scopes text[]; snapshot integer; groups jsonb; f jsonb; l jsonb; b jsonb; w jsonb; ids jsonb:='[]'; i jsonb; begin
 if not public.app_is_active_member() then raise exception 'MEMBER_REQUIRED';end if;
 if p_action not in ('prepare','read','confirm') or p_action is null then raise exception 'INVALID_INPUT';end if;
 if p_action<>'prepare' then
  select * into p from ai_create.proposals where id=p_id and actor=app_import.uid() and member=public.app_current_member_id();
  if not found then raise exception 'PROPOSAL_REFUSED';end if;
  -- Re-consent may replace the original grant. Revalidate the same principal's current authority.
  if p_grant is null then
   select id into p_grant from ai_connect.grants where user_id=app_import.uid() and client_id=p.client_id and member_id=public.app_current_member_id() and revoked_at is null and expires_at>now() order by created_at desc,id limit 1;
  end if;
 end if;
 select * into g from ai_connect.grants where id=p_grant and user_id=app_import.uid() and member_id=public.app_current_member_id() for share;
 select * into c from ai_connect.clients where id=g.client_id for share;
 if g.id is null or g.revoked_at is not null or g.expires_at<=now() or c.id is null or not c.enabled or (p.id is not null and p.client_id<>g.client_id) then raise exception 'PROPOSAL_REFUSED';end if;
 if p_action='prepare' then
  perform ai_create.validate_input(p_operation,p_input);
  req:=case when p_operation='create_trip' then p_input->>'requestId' else p_input#>>'{scope,requestId}' end;
  tid:=case when p_operation<>'create_trip' then (p_input#>>'{scope,tripId}')::uuid end;
  digest:=encode(sha256(convert_to(jsonb_build_object('operation',p_operation,'input',p_input)::text,'UTF8')),'hex');
  -- grant lock is shared, so serialize the unique idempotency principal independently.
  perform pg_advisory_xact_lock(hashtextextended(g.user_id::text||g.client_id::text||p_operation||req,0));
  select * into p from ai_create.proposals where actor=g.user_id and client_id=g.client_id and operation=p_operation and request_id=req for update;
  if found and (p.content<>p_input or p.operation<>p_operation) then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
  if p.id is null then
   if tid is not null then select version into snapshot from public.trips where id=tid;end if;
   insert into ai_create.proposals(grant_id,actor,client_id,member,operation,request_id,trip_id,content,content_hash,trip_version) values(g.id,app_import.uid(),g.client_id,g.member_id,p_operation,req,tid,p_input,digest,snapshot) returning * into p;
  end if;
 else
  select * into p from ai_create.proposals where id=p_id for update;
 end if;
 scopes:=array[p.operation];
 if p.operation='create_trip' and p.content ? 'flights' then scopes:=scopes||'add_flight'::text;end if;
 if p.operation='create_trip' and p.content ? 'lodgings' then scopes:=scopes||'add_lodging'::text;end if;
 if not scopes <@ g.operations then raise exception 'FORBIDDEN';end if;
 if p.trip_id is not null and p.operation<>'create_trip' then
  if not p.trip_id=any(public.ai_connect_effective_trips(g.id)) or not public.travel_can_edit(p.trip_id) then raise exception 'PROPOSAL_REFUSED';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',gr.id,'name',gr.name,'personal',(select count(*)=1 from public.group_members gm where gm.group_id=gr.id)) order by gr.id),'[]') into groups from public.groups gr where gr.id in(select public.app_member_group_ids());
 if p_action='confirm' then
  if p.content_hash is distinct from p_hash or p.version is distinct from p_version or p.content_hash<>encode(sha256(convert_to(jsonb_build_object('operation',p.operation,'input',p.content)::text,'UTF8')),'hex') then raise exception 'RECONFIRM_REQUIRED';end if;
  if p.result is null then
   if p.expires_at<=now() then raise exception 'RECONFIRM_REQUIRED';end if;
   perform ai_create.validate_input(p.operation,p.content);
   i:=p.content;tid:=p.trip_id;
   if p.operation='create_trip' then
    -- Exactly the App INSERT rule: active member + own group. Organizer is server-derived.
    if p_group is null or not p_group in(select public.app_member_group_ids()) then raise exception 'TRIP_FORBIDDEN';end if;
    insert into public.trips(name,group_id,organizer_member_id,visibility,start_date,end_date,start_timezone,end_timezone,base_currency)
     values(i->>'name',p_group,g.member_id,'private',(i->>'startDate')::date,(i->>'endDate')::date,i->>'timezone',i->>'timezone',coalesce(i->>'currency','TWD')) returning id into tid;
   else
    perform 1 from public.trips where id=tid and version=p.trip_version for update;
    if not found or not public.travel_can_edit(tid) then raise exception 'RECONFIRM_REQUIRED';end if;
   end if;
   for f in select value from jsonb_array_elements(coalesce(i->'flights',case when i ? 'flight' then jsonb_build_array(i->'flight') else '[]' end)) loop
    b:=public.app_save_travel_booking('flight',null,null,jsonb_build_object('trip_id',tid,'flight_no',f->>'flightNumber','dep_airport',f#>>'{departure,airport}','arr_airport',f#>>'{arrival,airport}','dep_terminal',f#>>'{departure,terminal}','arr_terminal',f#>>'{arrival,terminal}','dep_local',(f#>>'{departure,date}')||'T'||(f#>>'{departure,time}'),'dep_tz',f#>>'{departure,timezone}','arr_local',(f#>>'{arrival,date}')||'T'||(f#>>'{arrival,time}'),'arr_tz',f#>>'{arrival,timezone}'),array[g.member_id]);
    w:=public.app_save_travel_booking('wallet',null,null,jsonb_build_object('trip_id',tid,'category','flight','title',f->>'flightNumber','ref_type','flight_segment','ref_id',b->>'id','use_local',b->>'dep_local','tz',b->>'dep_tz','reservation_status',case when f->>'status'='confirmed' then 'reserved' else 'draft' end),array[g.member_id]);
    ids:=ids||jsonb_build_array(b->'id',w->'id');
   end loop;
   for l in select value from jsonb_array_elements(coalesce(i->'lodgings',case when i ? 'lodging' then jsonb_build_array(i->'lodging') else '[]' end)) loop
    b:=public.app_save_travel_booking('stay',null,null,jsonb_build_object('trip_id',tid,'name',l->>'name','address',l->>'address','map_url',l->>'url','check_in_local',(l->>'checkIn')||'T00:00:00','check_out_local',(l->>'checkOut')||'T00:00:00','tz',l->>'timezone'),array[g.member_id]);
    w:=public.app_save_travel_booking('wallet',null,null,jsonb_build_object('trip_id',tid,'category','lodging','title',l->>'name','ref_type','lodging_stay','ref_id',b->>'id','use_local',b->>'check_in_local','tz',b->>'tz','reservation_status',case when l->>'status'='confirmed' then 'reserved' else 'draft' end),array[g.member_id]);
    ids:=ids||jsonb_build_array(b->'id',w->'id');
   end loop;
   update ai_create.proposals set result=jsonb_build_object('authorizationId',p.id,'tripId',tid,'createdIds',ids,'operation',p.operation),trip_id=tid where id=p.id returning * into p;
  end if;
 end if;
 return jsonb_build_object('id',p.id,'tripId',case when p.operation<>'create_trip' then p.trip_id end,'operation',p.operation,'content',p.content,'hash',p.content_hash,'version',p.version,'expiresAt',p.expires_at,'groups',groups,'result',p.result);
end $$;
do $$ declare sig text;begin
 foreach sig in array array['public.ai_connect_effective_trips(uuid)','public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text,text,uuid[])','public.ai_connect_adjust(uuid,uuid[],uuid[])','public.ai_connect_connections()','public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid)'] loop
  execute format('grant create on schema public to ai_create_writer');
  execute format('alter function %s owner to ai_create_writer',sig);
  execute format('revoke all on function %s from public,anon,authenticated',sig);
  execute format('grant execute on function %s to authenticated',sig);
 end loop;
end $$;
revoke create on schema public from ai_create_writer;
grant create on schema ai_create to ai_create_writer;
alter function ai_create.validate(jsonb,jsonb) owner to ai_create_writer;
alter function ai_create.validate_input(text,jsonb) owner to ai_create_writer;
revoke create on schema ai_create from ai_create_writer;
revoke all on function ai_create.validate(jsonb,jsonb),ai_create.validate_input(text,jsonb) from public,anon,authenticated;
create table ai_create.production_v1(version integer primary key check(version=1));insert into ai_create.production_v1 values(1);
revoke all on ai_create.production_v1 from public,anon,authenticated;
notify pgrst,'reload schema';
$install$;
end $migration$;
commit;
