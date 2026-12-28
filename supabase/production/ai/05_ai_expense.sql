-- Stage 2. Apply AFTER 04. Synthetic local verification only; AI Import stays disabled.
begin;
do $migration$ begin
 if to_regclass('ai_create.stage2_baseline') is not null then return;end if;
 execute $install$
create table ai_create.stage2_baseline as select p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner from pg_proc p where p.oid in ('public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid)'::regprocedure,'ai_create.validate_input(text,jsonb)'::regprocedure,'ai_create.validate(jsonb,jsonb)'::regprocedure);
revoke all on ai_create.stage2_baseline from public,anon,authenticated;
alter table ai_connect.grants drop constraint ai_create_operations;
alter table ai_connect.grants add constraint ai_create_operations check(cardinality(operations) between 1 and 13 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging','add_expense']::text[]);
alter table ai_create.proposals drop constraint proposals_operation_check;
alter table ai_create.proposals add constraint proposals_operation_check check(operation in ('create_trip','add_flight','add_lodging','add_expense'));
alter table public.trip_expenses add column if not exists expense_date date;
grant execute on function public.app_trip_writable(uuid),public.app_list_trip_participants(uuid) to ai_create_writer;
grant insert(trip_id,item_name,amount,currency,amount_minor,payer,participants,split_type,split_details,is_transfer,kind,category,created_by,expense_date),select(id) on public.trip_expenses to ai_create_writer;
create policy ai_create_expense on public.trip_expenses for insert to ai_create_writer with check(public.app_trip_writable(trip_id) and created_by=public.app_current_member_id());
create policy ai_create_expense_read on public.trip_expenses for select to ai_create_writer using(public.app_trip_writable(trip_id) and created_by=public.app_current_member_id());
drop function public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid);
create or replace function ai_create.validate(s jsonb,v jsonb) returns void language plpgsql set search_path='' as $$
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
 elsif typ='boolean' then
  if jsonb_typeof(v)<>'boolean' or not (s->'enum') @> jsonb_build_array(v) then raise exception 'INVALID_INPUT';end if;
 elsif typ='number' then
  if jsonb_typeof(v)<>'number' or (v::text)::numeric <= (s->>'exclusiveMinimum')::numeric then raise exception 'INVALID_INPUT';end if;
 elsif typ='integer' then
  if jsonb_typeof(v)<>'number' or (v::text)::numeric<>trunc((v::text)::numeric) or (v::text)::numeric<(s->>'minimum')::numeric or (v::text)::numeric>(s->>'maximum')::numeric then raise exception 'INVALID_INPUT';end if;
 else raise exception 'INVALID_INPUT';end if;
end $$;
create or replace function ai_create.validate_input(op text,i jsonb) returns void language plpgsql set search_path='' as $$
declare schemas jsonb:='{"create_trip": {"type": "object", "properties": {"requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}, "name": {"type": "string", "minLength": 1, "maxLength": 100}, "startDate": {"type": "string", "format": "date"}, "endDate": {"type": "string", "format": "date"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "currency": {"type": "string", "pattern": "^[A-Z]{3}$"}, "travelers": {"type": "integer", "minimum": 1, "maximum": 999}, "flights": {"type": "array", "items": {"type": "object", "properties": {"flightNumber": {"type": "string", "minLength": 1, "maxLength": 16}, "departure": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "arrival": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}}, "required": ["flightNumber", "departure", "arrival", "status"], "additionalProperties": false}, "minItems": 1, "maxItems": 12}, "lodgings": {"type": "array", "items": {"type": "object", "properties": {"name": {"type": "string", "minLength": 1, "maxLength": 150}, "address": {"type": "string", "minLength": 1, "maxLength": 300}, "checkIn": {"type": "string", "format": "date"}, "checkOut": {"type": "string", "format": "date"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}, "url": {"type": "string", "minLength": 1, "maxLength": 1024}}, "required": ["name", "checkIn", "checkOut", "timezone", "status"], "additionalProperties": false}, "minItems": 1, "maxItems": 12}, "note": {"type": "string", "minLength": 1, "maxLength": 500}}, "required": ["requestId", "name", "startDate", "endDate", "timezone"], "additionalProperties": false}, "add_flight": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "flight": {"type": "object", "properties": {"flightNumber": {"type": "string", "minLength": 1, "maxLength": 16}, "departure": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "arrival": {"type": "object", "properties": {"airport": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}, "time": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "terminal": {"type": "string", "minLength": 1, "maxLength": 24}}, "required": ["airport", "date", "time", "timezone"], "additionalProperties": false}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}}, "required": ["flightNumber", "departure", "arrival", "status"], "additionalProperties": false}}, "required": ["scope", "flight"], "additionalProperties": false}, "add_lodging": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "lodging": {"type": "object", "properties": {"name": {"type": "string", "minLength": 1, "maxLength": 150}, "address": {"type": "string", "minLength": 1, "maxLength": 300}, "checkIn": {"type": "string", "format": "date"}, "checkOut": {"type": "string", "format": "date"}, "timezone": {"type": "string", "minLength": 1, "maxLength": 64}, "status": {"type": "string", "enum": ["tentative", "confirmed"]}, "url": {"type": "string", "minLength": 1, "maxLength": 1024}}, "required": ["name", "checkIn", "checkOut", "timezone", "status"], "additionalProperties": false}}, "required": ["scope", "lodging"], "additionalProperties": false}, "add_expense": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "expense": {"type": "object", "properties": {"name": {"type": "string", "minLength": 1, "maxLength": 120}, "amount": {"type": "number", "exclusiveMinimum": 0}, "currency": {"type": "string", "pattern": "^[A-Z]{3}$"}, "date": {"type": "string", "format": "date"}}, "required": ["name", "amount", "currency", "date"], "additionalProperties": false}}, "required": ["scope", "expense"], "additionalProperties": false}, "add_candidates": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "candidates": {"type": "array", "items": {"type": "object", "properties": {"clientRef": {"type": "string", "minLength": 1, "maxLength": 128}, "name": {"type": "string", "minLength": 1, "maxLength": 500}, "category": {"type": "string", "minLength": 1, "maxLength": 64}}, "required": ["clientRef", "name", "category"], "additionalProperties": false}, "minItems": 1, "maxItems": 50}, "selectedRefs": {"type": "array", "items": {"type": "string", "minLength": 1, "maxLength": 128}, "minItems": 1, "maxItems": 50}}, "required": ["scope", "candidates", "selectedRefs"], "additionalProperties": false}, "create_plan_draft": {"type": "object", "properties": {"scope": {"type": "object", "properties": {"tripId": {"type": "string", "format": "uuid"}, "requestId": {"type": "string", "minLength": 1, "maxLength": 128, "description": "同一提案重試必須使用相同的請求編號。"}}, "required": ["tripId", "requestId"], "additionalProperties": false}, "name": {"type": "string", "minLength": 1, "maxLength": 80}, "active": {"type": "boolean", "enum": [false]}, "placements": {"type": "array", "items": {"type": "object", "properties": {"candidateId": {"type": "string", "format": "uuid"}, "day": {"type": "integer", "minimum": 0, "maximum": 9999}, "start": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}, "end": {"type": "string", "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"}}, "required": ["candidateId", "day", "start", "end"], "additionalProperties": false}, "minItems": 1, "maxItems": 50}}, "required": ["scope", "name", "active", "placements"], "additionalProperties": false}}'; f jsonb; l jsonb; e jsonb; dep timestamptz; arr timestamptz; begin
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
 if op='add_expense' then
  if i#>>'{expense,currency}' not in ('TWD','USD','EUR','JPY','KRW')
   or (i#>>'{expense,amount}')::numeric*(case when i#>>'{expense,currency}' in ('JPY','KRW') then 1 else 100 end) <> trunc((i#>>'{expense,amount}')::numeric*(case when i#>>'{expense,currency}' in ('JPY','KRW') then 1 else 100 end))
   or (i#>>'{expense,amount}')::numeric*(case when i#>>'{expense,currency}' in ('JPY','KRW') then 1 else 100 end)>9007199254740991 then raise exception 'INVALID_INPUT';end if;
 end if;
end $$;
-- All reads/prepares/confirms lock grant and client before proposal, keeping revocation atomic.
create function public.ai_create_proposal(p_action text,p_id uuid default null,p_grant uuid default null,p_operation text default null,p_input jsonb default null,p_hash text default null,p_version integer default null,p_group uuid default null,p_expense_confirmation jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g ai_connect.grants; c ai_connect.clients; p ai_create.proposals; tid uuid; req text; digest text; scopes text[]; snapshot integer; groups jsonb; f jsonb; l jsonb; b jsonb; w jsonb; ids jsonb:='[]'; i jsonb; e jsonb; choice jsonb; payer text; shares jsonb; amount numeric; factor integer; expense_id uuid; members jsonb; begin
 if not public.app_is_active_member() then raise exception 'MEMBER_REQUIRED';end if;
 if p_action not in ('prepare','read','confirm') or p_action is null then raise exception 'INVALID_INPUT';end if;
 if p_action<>'prepare' then
  select * into p from ai_create.proposals where id=p_id and actor=app_import.uid() and member=public.app_current_member_id();
  if not found then raise exception 'PROPOSAL_REFUSED';end if;p_grant:=p.grant_id;
 end if;
 select * into g from ai_connect.grants where id=p_grant and user_id=app_import.uid() and member_id=public.app_current_member_id() for share;
 select * into c from ai_connect.clients where id=g.client_id for share;
 if g.id is null or g.revoked_at is not null or g.expires_at<=now() or c.id is null or not c.enabled then raise exception 'PROPOSAL_REFUSED';end if;
 if p_action='prepare' then
  perform ai_create.validate_input(p_operation,p_input);
  req:=case when p_operation='create_trip' then p_input->>'requestId' else p_input#>>'{scope,requestId}' end;
  tid:=case when p_operation<>'create_trip' then (p_input#>>'{scope,tripId}')::uuid end;
  digest:=encode(sha256(convert_to(jsonb_build_object('operation',p_operation,'input',p_input)::text,'UTF8')),'hex');
  -- grant lock is shared, so serialize the unique idempotency principal independently.
  perform pg_advisory_xact_lock(hashtextextended(g.id::text||req,0));
  select * into p from ai_create.proposals where grant_id=g.id and request_id=req for update;
  if found and (p.content<>p_input or p.operation<>p_operation) then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
  if p.id is null then
   if tid is not null then select version into snapshot from public.trips where id=tid;end if;
   insert into ai_create.proposals(grant_id,actor,member,operation,request_id,trip_id,content,content_hash,trip_version) values(g.id,app_import.uid(),g.member_id,p_operation,req,tid,p_input,digest,snapshot) returning * into p;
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
 if p.operation='add_expense' then
  if not public.app_trip_writable(p.trip_id) then raise exception 'PROPOSAL_REFUSED';end if;
  if not exists(select 1 from public.trips t where t.id=p.trip_id and (p.content#>>'{expense,date}')::date between t.start_date and t.end_date) then raise exception 'DATE_OUT_OF_RANGE';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.member_id,'name',m.nickname)),'[]') into members from public.app_list_trip_participants(p.trip_id) m;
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
   if p.operation='add_expense' then
    e:=i->'expense';choice:=p_expense_confirmation;
    if choice is null or jsonb_typeof(choice)<>'object' or not choice ?& array['payer','splits'] or exists(select 1 from jsonb_object_keys(choice) k where k not in ('payer','splits')) then raise exception 'INVALID_INPUT';end if;
    if jsonb_typeof(choice->'payer')<>'string' then raise exception 'INVALID_INPUT';end if;
    payer:=choice->>'payer';shares:=choice->'splits';
    if jsonb_typeof(shares)<>'object' or shares='{}'::jsonb then raise exception 'INVALID_INPUT';end if;
    factor:=case when e->>'currency' in ('KRW','JPY') then 1 else 100 end;
    if (select count(*) from public.app_list_trip_participants(tid) m where m.nickname=payer)<>1
      or exists(select 1 from jsonb_each(shares) s where (select count(*) from public.app_list_trip_participants(tid) m where m.nickname=s.key)<>1
       or jsonb_typeof(s.value)<>'number' or (s.value::text)::numeric<0 or (s.value::text)::numeric*factor<>trunc((s.value::text)::numeric*factor))
      or (select sum((value::text)::numeric) from jsonb_each(shares))<>(e->>'amount')::numeric then raise exception 'INVALID_INPUT';end if;
    -- Same writable lifecycle/author predicate and custom split model as App expenses.
    insert into public.trip_expenses(trip_id,item_name,amount,currency,amount_minor,payer,participants,split_type,split_details,is_transfer,kind,category,created_by,expense_date)
     values(tid,e->>'name',(e->>'amount')::numeric,e->>'currency',((e->>'amount')::numeric*factor)::bigint,payer,array(select jsonb_object_keys(shares)),'custom',shares,false,'actual','other',g.member_id,(e->>'date')::date) returning id into expense_id;
    ids:=jsonb_build_array(expense_id);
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
 return jsonb_build_object('id',p.id,'tripId',case when p.operation<>'create_trip' then p.trip_id end,'operation',p.operation,'content',p.content,'hash',p.content_hash,'version',p.version,'expiresAt',p.expires_at,'groups',groups,'members',members,'result',p.result);
end $$;

grant create on schema public to ai_create_writer;
alter function public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid,jsonb) owner to ai_create_writer;
revoke create on schema public from ai_create_writer;
revoke all on function public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid,jsonb) to authenticated;
-- Discovery must not advertise the existing import-backed operations when that
-- independent feature is unavailable. This migration never enables AI Import.
grant select(enabled) on app_import.state to ai_create_writer;
create function public.ai_connect_proposals_supported() returns text[] language sql stable security definer set search_path='' as $$
 select array['create_trip','add_flight','add_lodging','add_expense']::text[] || case when exists(select 1 from app_import.state where enabled) then array['add_candidates','create_plan_draft']::text[] else '{}'::text[] end
$$;
grant create on schema public to ai_create_writer;
alter function public.ai_connect_proposals_supported() owner to ai_create_writer;
revoke create on schema public from ai_create_writer;
revoke all on function public.ai_connect_proposals_supported() from public,anon;
grant execute on function public.ai_connect_proposals_supported() to authenticated,ai_connect_broker;
grant usage on schema ai_ops_p4b2,ai_ops_p4b3 to ai_create_writer;
grant select on ai_connect.proposals,ai_ops_p4b2.confirmations,ai_ops_p4b3.confirmations to ai_create_writer;
create policy ai_create_proposal_read on ai_connect.proposals for select to ai_create_writer using(user_id=app_import.uid());
create function public.ai_connect_find_proposal(p_grant uuid,p_trip uuid,p_operation text,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare g ai_connect.grants;p ai_connect.proposals;receipt jsonb;begin
 select * into g from ai_connect.grants where id=p_grant and user_id=app_import.uid() and member_id=public.app_current_member_id() for share;
 if g.id is null or g.revoked_at is not null or g.expires_at<=now() or not p_operation=any(g.operations)
 or not p_trip=any(public.ai_connect_effective_trips(g.id)) or not exists(select 1 from ai_connect.clients where id=g.client_id and enabled) then raise exception 'PROPOSAL_REFUSED';end if;
 if exists(select 1 from ai_create.proposals where grant_id=g.id and request_id=p_input#>>'{scope,requestId}') then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
 select * into p from ai_connect.proposals where grant_id=g.id and trip_id=p_trip and content#>>'{scope,requestId}'=p_input#>>'{scope,requestId}' order by created_at limit 1;
 if p.id is null then return null;end if;
 if p.operation<>p_operation or (p.content - 'operation' #- '{scope,expectedVersion}')<>p_input then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
 if p_operation='create_plan_draft' then select result into receipt from ai_ops_p4b3.confirmations where id=p.id;else select result into receipt from ai_ops_p4b2.confirmations where id=p.id;end if;
 return jsonb_build_object('id',p.id,'preview',p.preview,'receipt',case when receipt is not null then jsonb_strip_nulls(jsonb_build_object('batchId',receipt->'batchId','receiptId',receipt->'batchId','requestId',receipt->'requestId','createdIds',receipt->'createdIds','updatedIds',receipt->'updatedIds','draftId',receipt->'draftId')) end);
end $$;
grant create on schema public to ai_create_writer;
alter function public.ai_connect_find_proposal(uuid,uuid,text,jsonb) owner to ai_create_writer;
revoke create on schema public from ai_create_writer;
revoke all on function public.ai_connect_find_proposal(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.ai_connect_find_proposal(uuid,uuid,text,jsonb) to authenticated;
-- One idempotency principal across both the Stage 1/expense store and the
-- existing candidate/draft store. All paths acquire the same transaction lock.
create function ai_create.request_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare req text;other ai_connect.proposals;begin
 req:=case when tg_table_schema='ai_create' then to_jsonb(new)->>'request_id' else new.content#>>'{scope,requestId}' end;
 perform pg_advisory_xact_lock(hashtextextended(new.grant_id::text||req,0));
 if tg_table_schema='ai_create' then
  if exists(select 1 from ai_connect.proposals where grant_id=new.grant_id and content#>>'{scope,requestId}'=req) then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
 else
  if exists(select 1 from ai_create.proposals where grant_id=new.grant_id and request_id=req) then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
  select * into other from ai_connect.proposals where grant_id=new.grant_id and content#>>'{scope,requestId}'=req limit 1;
  if other.id is not null and (other.operation<>new.operation or (other.content #- '{scope,expectedVersion}')<>(new.content #- '{scope,expectedVersion}')) then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT';end if;
 end if;
 return new;
end $$;
grant create on schema ai_create to ai_create_writer;
alter function ai_create.request_guard() owner to ai_create_writer;
revoke create on schema ai_create from ai_create_writer;
revoke all on function ai_create.request_guard() from public,anon,authenticated;
create trigger ai_create_request_guard before insert on ai_create.proposals for each row execute function ai_create.request_guard();
create trigger ai_create_request_guard before insert on ai_connect.proposals for each row execute function ai_create.request_guard();
notify pgrst,'reload schema';
$install$;
end $migration$;
commit;
