-- D/E: source-linked public summaries. Requires 06; never reads private booking data.
begin;
alter table app_mates.items add column if not exists source_id uuid;
create unique index if not exists mates_source_unique on app_mates.items(kind,source_id) where source_id is not null;

create or replace function app_mates.participant(p_trip uuid,p_member uuid) returns boolean
language sql stable security definer set search_path='' as $$
 -- Mirror app_trip_shared_content for any candidate member, then narrow by
 -- participants. Group admins/creators bypass only the participant narrowing.
 select exists(select 1 from public.trip_members m join public.trips t on t.id=p_trip
 where m.id=p_member and m.status='active' and m.user_id is not null
 and (t.organizer_member_id=m.id
   or exists(select 1 from public.trip_participants p where p.trip_id=t.id and p.member_id=m.id)
   or (t.visibility='group_shared' and exists(select 1 from public.group_members g where g.group_id=t.group_id and g.member_id=m.id)))
 and (t.organizer_member_id=m.id or to_jsonb(t)->>'created_by'=m.id::text
   or exists(select 1 from public.group_members g where g.group_id=t.group_id and g.member_id=m.id and g.role='admin')
   or exists(select 1 from public.trip_participants p where p.trip_id=t.id and p.member_id=m.id)
   or not exists(select 1 from public.trip_participants p where p.trip_id=t.id)))
$$;
create or replace function app_mates.assert_participant(p_trip uuid,p_lock boolean default false) returns void
language plpgsql security definer set search_path='' as $$ begin
 if p_lock then
 perform id from public.trips where id=p_trip for share;
 perform id from public.trip_members where id=public.app_current_member_id() for share;
 perform member_id from public.trip_participants where trip_id=p_trip for share;
 perform member_id from public.group_members where member_id=public.app_current_member_id() for share;
 end if;
 if not app_mates.allowed(p_trip) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
end $$;

-- Decode the entire query before splitting delimiters, including nested escapes.
-- Malformed escapes/UTF-8 fail closed, exactly like decodeURIComponent.
create or replace function app_mates.decode_query(v text) returns text
language plpgsql immutable set search_path='' as $$
declare result text:=v; bytes bytea; i integer; ch text; begin
 while strpos(result,'%')>0 loop
 bytes:=''::bytea; i:=1;
 while i<=length(result) loop
 ch:=substr(result,i,1);
 if ch='%' then
 if substr(result,i+1,2) !~ '^[A-Fa-f0-9]{2}$' then return null; end if;
 bytes:=bytes||decode(substr(result,i+1,2),'hex'); i:=i+3;
 else bytes:=bytes||convert_to(ch,'UTF8'); i:=i+1; end if;
 end loop;
 result:=convert_from(bytes,'UTF8');
 end loop;
 return result;
 exception when others then return null;
end $$;
-- Check even discarded tracking parameters; never retain opaque values or URLs.
create or replace function app_mates.safe_query_part(v text) returns boolean
language sql immutable set search_path='' as $$
 select v is not null and v !~* '([a-z][a-z0-9+.-]*://|https?:|www[.]|[a-z0-9-]+[.][a-z]{2,}([/:?]|$)|@|\\|[[:cntrl:]]|manage|mybooking|order|reservation|confirmation|checkout|account|login|auth|payment|secure|token|session|admin|private|sig|pin|booking_number|[A-Za-z0-9_-]{16,})'
 and not exists(select 1 from regexp_split_to_table(v,'[^A-Za-z0-9]') word where length(word)>=10 and word ~ '[A-Za-z]' and word ~ '[0-9]')
$$;

-- Reviewed URL patterns. Unknown query parameters are refused; tracking is discarded.
create or replace function app_mates.clean_url(p_url text,p_map boolean) returns text
language plpgsql immutable set search_path='' as $$
declare host text; path text; base text; query text; pair text; key text; val text; map_query text:=''; begin
 if coalesce(p_url,'')='' then return ''; end if;
 if length(p_url)>300 or p_url !~ '^https://[A-Za-z0-9.-]+(/[^[:space:]#]*)?$' or p_url ~* '(@|\\|[[:cntrl:]]|manage|mybooking|order|reservation|confirmation|checkout|account|login|auth|payment|secure|token|session|admin|private)' then return null; end if;
 host:=lower(substring(p_url from '^https://([^/?]+)'));
 path:=split_part(regexp_replace(p_url,'^https://[^/]+',''),'?',1);
 if path ~ '%' then return null; end if;
 if path='' then path:='/'; end if;
 query:=app_mates.decode_query(case when strpos(p_url,'?')>0 then substr(p_url,strpos(p_url,'?')+1) else '' end);
 if query is null then return null; end if;
 if query<>'' then
 foreach pair in array string_to_array(query,'&') loop
 if pair='' then continue; end if;
 key:=lower(split_part(pair,'=',1));
 val:=case when strpos(pair,'=')>0 then substr(pair,strpos(pair,'=')+1) else '' end;
 if not app_mates.safe_query_part(key) or not app_mates.safe_query_part(val) then return null; end if;
 if key !~ '^(utm_(source|medium|campaign|content|term)|label|aid|ref|source)$' then
 if p_map and host in ('google.com','www.google.com','maps.google.com','maps.apple.com','map.naver.com','maps.naver.com','map.kakao.com') and key ~ '^(q|query|ll|sll|lat|lon|lng|address|api)$' and val ~ '^[A-Za-z0-9一-龥_+., -]{1,150}$' then map_query:=map_query||case when map_query='' then '?' else '&' end||key||'='||replace(val,' ','+'); else return null; end if; end if;
 end loop;
 end if;
 if host !~ '^[a-z0-9]+(-[a-z0-9]+)*([.][a-z0-9]+(-[a-z0-9]+)*){1,3}$' or host ~* '(deadbeef|[a-f0-9]{8,}|[a-z0-9]{24,})' then return null; end if;
 if exists(select 1 from regexp_split_to_table(host,'[.]') label where length(label)>=12 and label ~ '[A-Za-z]' and label ~ '[0-9]') or exists(select 1 from regexp_split_to_table(substring(p_url from '^https://([^/?]+)'),'[.]') label where length(label)>=12 and label ~ '[a-z]' and label ~ '[A-Z]') then return null; end if;
 base:='https://'||host||path;
 if p_map then
 if (host in ('google.com','www.google.com','maps.google.com') and path ~ '^/maps/(search|place)/[A-Za-z一-龥][A-Za-z一-龥 _+.,/-]*$')
 or (host in ('maps.apple.com','map.naver.com','maps.naver.com','map.kakao.com') and path ~ '^/(p/)?(entry/place|place|search|link)/[A-Za-z0-9一-龥_+.,/-]+$')
 or (host in ('maps.app.goo.gl','naver.me','kko.to') and path ~ '^/[A-Za-z0-9_-]{3,40}$') or (host in ('google.com','www.google.com','maps.google.com','maps.apple.com','map.naver.com','maps.naver.com','map.kakao.com') and path in ('','/','/maps','/maps/','/maps/search/') and map_query<>'') then return base||map_query; end if;
 else
 if path in ('','/') then return 'https://'||host||'/'; end if;
 if (host in ('booking.com','www.booking.com') and path ~ '^/hotel/[a-z]{2}/[A-Za-z0-9_-]+[.]html$')
 or (host in ('agoda.com','www.agoda.com') and path ~ '^/([a-z-]+/)?[A-Za-z0-9_-]+/hotel/[A-Za-z0-9_/-]+[.]html$')
 or (host in ('hotels.com','www.hotels.com','expedia.com','www.expedia.com') and path ~ '^/[A-Za-z0-9_.-]+[.]Hotel-Information$')
 -- Official property sites: explicit public information paths only.
 or (host !~ '(booking[.]com|agoda[.]com|hotels[.]com|expedia[.]com)' and path ~ '^/(hotel|hotels|rooms|accommodation|location|about)(/[A-Za-z0-9_-]+)*/?$') then return base; end if;
 end if;
 return null;
end $$;
create or replace function app_mates.public_url(p_url text,p_map boolean) returns boolean
language sql immutable set search_path='' as $$ select app_mates.clean_url(p_url,p_map) is not null $$;

-- Unsafe free text is omitted rather than causing a private source save to fail.
create or replace function app_mates.safe_text(v text) returns text
language sql immutable set search_path='' as $$
 select case when coalesce(v,'') ~* '(@|https?://|www[.]|[[:cntrl:]]|([0-9][ ()+./-]*){7}|passport|護照|booking|order|confirmation|PNR|訂位|訂單|確認碼|付款|刷卡|信用卡|[$€£¥₩]|[A-Za-z0-9_-]{16,})' or coalesce(v,'') ~* '(USD|TWD|NTD|JPY|KRW|EUR|GBP)[[:space:]]*[0-9]|[0-9][[:space:]]*(元|圓|USD|TWD|NTD|JPY|KRW|EUR|GBP)' or exists(select 1 from regexp_split_to_table(coalesce(v,''),'[^A-Za-z0-9]') word where length(word)>=10 and word ~ '[A-Za-z]' and word ~ '[0-9]') then '' else left(coalesce(v,''),100) end
$$;
create or replace function app_mates.source_summary(p_kind text,r jsonb) returns jsonb
language plpgsql immutable security definer set search_path='' as $$ declare s jsonb; k text; begin
 if p_kind='flight' then
 s:=jsonb_build_object('name',coalesce(nullif(app_mates.safe_text(r->>'flight_no'),''),'航班'));
 foreach k in array array['flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','arr_local','dep_tz','arr_tz'] loop
 s:=s||jsonb_build_object(k,coalesce(case when k in ('dep_local','arr_local') then replace(left(r->>k,19),' ','T') else app_mates.safe_text(r->>k) end,''));
 end loop;
 else
 s:=jsonb_build_object('name',coalesce(nullif(app_mates.safe_text(r->>'name'),''),'住宿'),'address',app_mates.safe_text(r->>'address'),
 'check_in',left(r->>'check_in_local',10),'check_out',left(r->>'check_out_local',10),
 'map_url',coalesce(app_mates.clean_url(r->>'map_url',true),''),'website_url',coalesce(app_mates.clean_url(coalesce(r->>'website_url',r->>'map_url'),false),''));
 end if;
 return s;
end $$;
create or replace function app_mates.sync_source(p_kind text,r jsonb,p_deleted boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$ declare result uuid; s jsonb; prior jsonb; current_row jsonb; rid uuid:=gen_random_uuid(); actor uuid:=public.app_current_member_id(); begin
 s:=app_mates.source_summary(p_kind,r);
 select to_jsonb(i) into prior from app_mates.items i where kind=p_kind and source_id=(r->>'id')::uuid for update;
 insert into app_mates.items(trip_id,kind,source_id,summary,status)
 values((r->>'trip_id')::uuid,p_kind,(r->>'id')::uuid,s,case when p_deleted then 'cancelled' else 'pending' end)
 on conflict(kind,source_id) where source_id is not null do update
 set summary=excluded.summary,trip_id=excluded.trip_id,
 status=case when p_deleted then 'cancelled' else app_mates.items.status end,
 version=app_mates.items.version+1
 where app_mates.items.summary is distinct from excluded.summary or app_mates.items.trip_id<>excluded.trip_id or (p_deleted and app_mates.items.status<>'cancelled')
 returning id into result;
 if result is not null and actor is not null then
 select to_jsonb(i) into current_row from app_mates.items i where id=result;
 insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,before_data,after_data)
 values((r->>'trip_id')::uuid,result,'item',actor,rid,'share',jsonb_build_object('source_sync',true),prior,current_row);
 end if;
 if result is null then select id into result from app_mates.items where kind=p_kind and source_id=(r->>'id')::uuid; end if;
 return result;
end $$;
-- Optional 07 integration: source rollback must not leave cancelled orphan projections.
-- No caller-controlled bypass: the current ledger row must be a running undo by this actor.
create or replace function app_mates.unified_undo_source(p_trip uuid,p_kind text,p_source uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$ begin
 if to_regclass('ai_unified.operations') is null then return false;end if;
 return exists(select 1 from ai_unified.operations u join ai_unified.operations o on o.id=(u.input->>'operationId')::uuid
 join ai_unified.changes c on c.operation_id=o.id
 where u.id=nullif(current_setting('ai_unified.operation',true),'')::uuid and u.operation='undo_operation' and u.status='running'
 and u.actor=app_import.uid() and o.actor=u.actor and o.client_id=u.client_id and o.trip_id=p_trip and o.status='applied'
 and c.table_name=case when p_kind='flight' then 'flight_segments' else 'lodging_stays' end
 and c.row_id=p_source and c.before_data is null and c.after_data is not null);
end $$;
create or replace function app_mates.unified_undo_cleanup(p_trip uuid,p_operation uuid) returns void
language plpgsql security definer set search_path='' as $$ declare o record;i record;v jsonb;begin
 select original.* into o from ai_unified.operations u join ai_unified.operations original on original.id=p_operation
 where u.id=nullif(current_setting('ai_unified.operation',true),'')::uuid and u.operation='undo_operation' and u.status='running'
 and u.input->>'operationId'=p_operation::text and u.actor=app_import.uid() and original.actor=u.actor
 and original.client_id=u.client_id and original.trip_id=p_trip and original.status='applied';
 if not found then raise exception 'UNDO_REFUSED';end if;
 -- Recheck the public snapshot inside the privileged helper; later mate work is never removed.
 v:=public.app_mates_read(p_trip);
 if o.shared_snapshot is distinct from jsonb_build_object('items',v->'items','planner',v->'planner') then raise exception 'UNDO_CONFLICT';end if;
 for i in select id from app_mates.items where trip_id=p_trip and
 app_mates.unified_undo_source(p_trip,kind,source_id) for update loop
  delete from app_mates.history where trip_id=p_trip and entity_kind='item' and entity_id=i.id;
  delete from app_mates.items where id=i.id;
 end loop;
 if o.operation='create_trip' then
  -- Any extra shared item, proposal, invite, planner or tidy receipt keeps its FK protection.
  -- A newly created trip has only its automatically linked source items and their history.
  if exists(select 1 from app_mates.items where trip_id=p_trip)
    or exists(select 1 from app_mates.history where trip_id=p_trip)
    or exists(select 1 from app_mates.planners where trip_id=p_trip)
    or exists(select 1 from app_mates.tidy_receipts where trip_id=p_trip) then raise exception 'UNDO_CONFLICT';end if;
 end if;
end $$;
create or replace function app_mates.source_trigger() returns trigger
language plpgsql security definer set search_path='' as $$ begin
 if tg_op='DELETE' and app_mates.unified_undo_source(old.trip_id,case when tg_table_name='flight_segments' then 'flight' else 'lodging' end,old.id) then return null;end if;
 perform app_mates.sync_source(case when tg_table_name='flight_segments' then 'flight' else 'lodging' end,case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end,tg_op='DELETE');
 return null;
end $$;
drop trigger if exists shared_booking_sync on public.flight_segments;
create trigger shared_booking_sync after insert or update or delete on public.flight_segments for each row execute function app_mates.source_trigger();
drop trigger if exists shared_booking_sync on public.lodging_stays;
create trigger shared_booking_sync after insert or update or delete on public.lodging_stays for each row execute function app_mates.source_trigger();
create or replace function public.app_mates_read(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 perform app_mates.assert_participant(p_trip);
 return jsonb_build_object('me',public.app_current_member_id(),
 'organizer',public.app_can_manage_trip(p_trip),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'nickname',case when m.nickname ~ '(@|[[:cntrl:]])' or length(regexp_replace(m.nickname,'[^0-9]','','g'))>=7 then '旅伴' else left(m.nickname,60) end) order by m.id),'[]') from public.trip_members m where app_mates.participant(p_trip,m.id)),
 'planner',coalesce((select jsonb_build_object('member_id',case when app_mates.participant(p_trip,member_id) then member_id end,'version',version) from app_mates.planners where trip_id=p_trip),'{"member_id":null,"version":0}'::jsonb),
 'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('assignee',case when app_mates.participant(p_trip,i.assignee) then i.assignee end) order by i.id),'[]') from app_mates.items i where trip_id=p_trip),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'entity_id',h.entity_id,'entity_kind',h.entity_kind,'actor',h.actor,'origin',h.origin,'source',h.origin,'confirmed_at',h.confirmed_at,'before',h.before_data,'after',h.after_data) order by h.confirmed_at desc),'[]') from app_mates.history h where h.trip_id=p_trip),
 'invites',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'expires_at',i.expires_at,'used_count',i.used_count,'revoked_at',i.revoked_at)),'[]') from app_mates.invites m join public.invitations i on i.id=m.id where m.trip_id=p_trip and public.app_can_manage_trip(p_trip)));
end $$;
create or replace function app_mates.apply_write(p_trip uuid,p_id uuid,p_version integer,p_request uuid,p_origin text,p_value jsonb,p_confirm boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare url_key text; v_actor uuid:=public.app_current_member_id(); old app_mates.items; next app_mates.items; h app_mates.history; request jsonb; begin
 perform app_mates.assert_participant(p_trip,true);
 if p_confirm is distinct from true or p_request is null or p_origin is null or p_origin not in ('manual','paste','share','ai') or p_version is null or p_value is null or jsonb_typeof(p_value)<>'object' or exists(select 1 from jsonb_object_keys(p_value) k where k not in ('kind','summary','status','assignee')) then raise exception 'MATES_INVALID'; end if;
 -- Unchanged source projections already passed source_summary's privacy policy.
 -- They may contain optional airports or human-readable terminals that manual
 -- summary validation intentionally refuses. Validate only edited summaries.
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 select * into old from app_mates.items where id=p_id and trip_id=p_trip for update;
 if old.source_id is null or old.kind is distinct from p_value->>'kind' then
 perform app_mates.validate(p_value->>'kind',p_value->'summary');
 for url_key in select unnest(array['website_url','map_url']) loop
 if p_value->'summary' ? url_key then p_value:=jsonb_set(p_value,array['summary',url_key],to_jsonb(app_mates.clean_url(p_value#>>array['summary',url_key],url_key='map_url'))); end if; end loop;
 end if;
 if p_value->>'status' is null or p_value->>'status' not in ('pending','booked','cancelled') then raise exception 'MATES_INVALID'; end if;
 if nullif(p_value->>'assignee','') is not null and not app_mates.participant(p_trip,(p_value->>'assignee')::uuid) then raise exception 'MATES_ASSIGNEE'; end if;
 request:=jsonb_build_object('id',p_id,'version',p_version,'origin',p_origin,'value',p_value);
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 perform app_mates.assert_participant(p_trip,true);
 select * into h from app_mates.history hx where hx.trip_id=p_trip and hx.actor=v_actor and hx.request_id=p_request;
 if found then
  if h.request<>request then raise exception 'MATES_REPLAY_MISMATCH'; end if;
  return jsonb_build_object('id',h.entity_id,'version',h.after_data->'version','history_id',h.id);
 end if;
 if p_id is null then
  if p_version<>0 then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
  insert into app_mates.items(trip_id,kind,summary,status,assignee) values(p_trip,p_value->>'kind',p_value->'summary',p_value->>'status',nullif(p_value->>'assignee','')::uuid) returning * into next;
 else
  select * into old from app_mates.items where id=p_id and trip_id=p_trip for update;
  if not found or old.version<>p_version then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
  if old.source_id is not null and old.summary is distinct from p_value->'summary' then raise exception 'MATES_SOURCE_EDIT_REQUIRED'; end if;
  if old.kind<>p_value->>'kind' then raise exception 'MATES_INVALID'; end if;
  update app_mates.items set summary=p_value->'summary',status=p_value->>'status',assignee=nullif(p_value->>'assignee','')::uuid,version=version+1 where id=p_id returning * into next;
 end if;
 insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,before_data,after_data)
 values(p_trip,next.id,'item',v_actor,p_request,p_origin,request,case when old.id is not null then to_jsonb(old) end,to_jsonb(next)) returning * into h;
 return jsonb_build_object('id',next.id,'version',next.version,'history_id',h.id);
end $$;

-- Legacy booking member validation follows the same fallback; write authority stays unchanged.
create or replace function public.app_save_travel_booking(p_kind text,p_id uuid,p_version int,p_input jsonb,p_members uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare tab text; linktab text; linkkey text; allowed text[]; cols text; vals text; setters text;
 trip uuid; actor uuid:=public.app_current_member_id(); previous jsonb; result jsonb; member uuid;
 refkind text;
begin
 perform app_phase1.require_operations();
 case p_kind
 when 'flight' then tab:='flight_segments'; linktab:='flight_segment_passengers'; linkkey:='segment_id'; refkind:='flight_segment';
 allowed:=array['trip_id','airline','flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','dep_tz','arr_local','arr_tz','cabin','notes'];
 when 'stay' then tab:='lodging_stays'; linktab:='lodging_stay_members'; linkkey:='stay_id'; refkind:='lodging_stay';
 allowed:=array['trip_id','name','address','map_url','check_in_local','check_out_local','tz','breakfast','notes','free_cancel_until','total_price_minor','currency'];
 when 'wallet' then tab:='wallet_items'; linktab:='wallet_item_holders'; linkkey:='wallet_item_id';
 allowed:=array['trip_id','category','title','use_local','tz','ref_type','ref_id','reservation_status','payment_status','ticket_status'];
 else raise exception 'TRAVEL_INVALID_KIND' using errcode='23514'; end case;
 if exists(select 1 from jsonb_object_keys(p_input) k where not k=any(allowed)) then raise exception 'TRAVEL_INVALID_FIELDS' using errcode='23514'; end if;
 trip:=(p_input->>'trip_id')::uuid;
 -- Global fence -> trip lock -> renewed fence/authorization -> child locks.
 perform 1 from public.trips where id=trip for update;
 perform app_phase1.require_operations();
 if actor is null or not coalesce(public.travel_can_edit(trip),false) then raise exception 'TRAVEL_FORBIDDEN' using errcode='42501'; end if;
 if p_id is not null then
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',tab) into previous using p_id;
  if previous is null or (previous->>'trip_id')::uuid<>trip or
    (p_kind in ('flight','wallet') and (previous->>'created_by')::uuid<>actor) then
   raise exception 'TRAVEL_FORBIDDEN' using errcode='42501'; end if;
  if (previous->>'version')::int is distinct from p_version then raise exception 'TRAVEL_VERSION_CONFLICT' using errcode='40001'; end if;
 end if;
 if p_members is null then raise exception 'TRAVEL_MEMBERS_REQUIRED' using errcode='23514'; end if;
 foreach member in array p_members loop
  if not exists(select 1 from public.trip_participants where trip_id=trip and member_id=member) and not app_mates.participant(trip,member) then
   raise exception 'TRAVEL_INVALID_MEMBER' using errcode='23514'; end if;
 end loop;
 -- Populate only supplied, validated columns, so database defaults still apply.
 select string_agg(format('%I',k),','),string_agg(format('r.%I',k),','),string_agg(format('%I=r.%I',k,k),',')
 into cols,vals,setters from jsonb_object_keys(p_input) k;
 if p_id is null then
  p_id:=gen_random_uuid();
  if p_kind in ('flight','wallet') then p_input:=p_input||jsonb_build_object('created_by',actor); cols:=cols||',created_by'; vals:=vals||',r.created_by'; end if;
  execute format('insert into public.%1$I (%2$s,id) select %3$s,$2 from jsonb_populate_record(null::public.%1$I,$1) r returning to_jsonb(%1$I)',tab,cols,vals) into result using p_input,p_id;
 else
  execute format('update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I,$1) r where t.id=$2 returning to_jsonb(t)',tab,setters) into result using p_input,p_id;
 end if;
 execute format('delete from public.%I where %I=$1',linktab,linkkey) using p_id;
 execute format('insert into public.%I(%I,member_id) select $1,m from (select distinct unnest($2::uuid[]) m) q',linktab,linkkey) using p_id,p_members;
 if refkind is not null then insert into public.travel_timeline_refs values(trip,refkind,p_id) on conflict do nothing; end if;
 return result;
end $$;

-- Preview reveals only the same projection as shared cards, with a public snapshot token.
create or replace function app_mates.tidy_rows(p_trip uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',s.kind,'source_id',s.id,'summary',s.summary,'status','pending','token',md5(s.summary::text||s.version::text)) order by s.kind,s.id),'[]'::jsonb)
 from (
 select 'flight' kind,f.id,f.version,app_mates.source_summary('flight',to_jsonb(f)) summary from public.flight_segments f where f.trip_id=p_trip
 union all select 'lodging',l.id,l.version,app_mates.source_summary('lodging',to_jsonb(l)) from public.lodging_stays l where l.trip_id=p_trip
 ) s where not exists(select 1 from app_mates.items i where i.kind=s.kind and i.source_id=s.id)
$$;
create table if not exists app_mates.tidy_receipts(
 trip_id uuid not null references public.trips(id),actor uuid not null references public.trip_members(id),request_id uuid not null,
 preview jsonb not null,result jsonb not null,primary key(trip_id,actor,request_id)
);
revoke all on app_mates.tidy_receipts from public,anon,authenticated;
alter table app_mates.tidy_receipts enable row level security;
create or replace function public.app_mates_tidy_preview(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 perform app_mates.assert_participant(p_trip);
 return app_mates.tidy_rows(p_trip);
end $$;
create or replace function public.app_mates_tidy(p_trip uuid,p_preview jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare receipt app_mates.tidy_receipts; r jsonb; ids jsonb:='[]'; source jsonb; iid uuid; begin
 perform app_mates.assert_participant(p_trip,true);
 if p_request is null or p_preview is null or jsonb_typeof(p_preview)<>'array' then raise exception 'MATES_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 select * into receipt from app_mates.tidy_receipts where trip_id=p_trip and actor=public.app_current_member_id() and request_id=p_request;
 if found then
 if receipt.preview<>p_preview then raise exception 'MATES_REPLAY_MISMATCH'; end if;
 return receipt.result;
 end if;
 perform id from public.flight_segments where trip_id=p_trip order by id for update;
 perform id from public.lodging_stays where trip_id=p_trip order by id for update;
 if app_mates.tidy_rows(p_trip)<>p_preview then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
 for r in select value from jsonb_array_elements(p_preview) loop
 if r->>'kind'='flight' then select to_jsonb(f) into source from public.flight_segments f where id=(r->>'source_id')::uuid and trip_id=p_trip;
 else select to_jsonb(l) into source from public.lodging_stays l where id=(r->>'source_id')::uuid and trip_id=p_trip; end if;
 iid:=app_mates.sync_source(r->>'kind',source);
 ids:=ids||jsonb_build_array(iid);
 end loop;
 insert into app_mates.tidy_receipts values(p_trip,public.app_current_member_id(),p_request,p_preview,jsonb_build_object('item_ids',ids));
 return jsonb_build_object('item_ids',ids);
end $$;

-- Existing explicit-share callers resolve to the unique source item, never a second copy.
create or replace function public.app_mates_share(p_trip uuid,p_kind text,p_source uuid,p_request uuid,p_summary jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$ declare r jsonb; iid uuid; begin
 perform app_mates.assert_participant(p_trip,true);
 perform app_mates.validate(p_kind,p_summary);
 if p_request is null then raise exception 'MATES_INVALID'; end if;
 if p_kind='flight' then
 select to_jsonb(f) into r from public.flight_segments f where id=p_source and trip_id=p_trip and created_by=public.app_current_member_id() for update;
 elsif p_kind='lodging' then
 select to_jsonb(l) into r from public.lodging_stays l where id=p_source and trip_id=p_trip and exists(select 1 from public.lodging_stay_members m where m.stay_id=l.id and m.member_id=public.app_current_member_id()) for update;
 else raise exception 'MATES_INVALID'; end if;
 if r is null then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 iid:=app_mates.sync_source(p_kind,r);
 return (select jsonb_build_object('id',id,'version',version) from app_mates.items where id=iid);
end $$;

create or replace function public.app_mates_undo(p_trip uuid,p_history uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h app_mates.history; prior app_mates.history; current_value jsonb; next_value jsonb; hid uuid; v_actor uuid:=public.app_current_member_id(); begin
 perform app_mates.assert_participant(p_trip,true);
 if p_request is null then raise exception 'MATES_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 perform app_mates.assert_participant(p_trip,true);
 select * into prior from app_mates.history hx where hx.trip_id=p_trip and hx.actor=v_actor and hx.request_id=p_request;
 if found then
  if prior.origin<>'undo' or prior.request<>jsonb_build_object('undo',p_history) then raise exception 'MATES_REPLAY_MISMATCH'; end if;
  return jsonb_build_object('history_id',prior.id);
 end if;
 select * into h from app_mates.history hx where hx.id=p_history and hx.trip_id=p_trip and hx.actor=v_actor;
 if not found then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 if h.entity_kind='item' then
  select to_jsonb(i) into current_value from app_mates.items i where id=h.entity_id for update;
 else
  select to_jsonb(p) into current_value from app_mates.planners p where trip_id=p_trip for update;
 end if;
 if current_value->'version' is distinct from h.after_data->'version' then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
 if h.entity_kind='item' then
  next_value:=coalesce(h.before_data,current_value||'{"status":"cancelled","assignee":null}'::jsonb);
  if not app_mates.participant(p_trip,(next_value->>'assignee')::uuid) then next_value:=next_value||'{"assignee":null}'::jsonb; end if;
  if current_value->>'source_id' is not null then next_value:=jsonb_set(next_value,'{summary}',current_value->'summary'); end if;
  update app_mates.items set summary=next_value->'summary',status=next_value->>'status',assignee=(next_value->>'assignee')::uuid,version=version+1 where id=h.entity_id returning to_jsonb(items) into next_value;
 else
  next_value:=coalesce(h.before_data,'{"member_id":null}'::jsonb);
  if not app_mates.participant(p_trip,(next_value->>'member_id')::uuid) then next_value:=next_value||'{"member_id":null}'::jsonb; end if;
  update app_mates.planners set member_id=(next_value->>'member_id')::uuid,version=version+1 where trip_id=p_trip returning to_jsonb(planners) into next_value;
 end if;
 insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,before_data,after_data)
 values(p_trip,h.entity_id,h.entity_kind,v_actor,p_request,'undo',jsonb_build_object('undo',p_history),current_value,next_value) returning id into hid;
 return jsonb_build_object('history_id',hid);
end $$;
create or replace function public.app_mates_propose(p_trip uuid,p_id uuid,p_version integer,p_request uuid,p_patch jsonb,p_grant uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare url_key text; item app_mates.items; prior app_mates.proposals; next_value jsonb; req jsonb; begin
 perform app_mates.assert_participant(p_trip,true);
 perform app_mates.assert_grant(p_grant,p_trip,'propose_shared_update');
 if p_id is null or p_request is null or p_version is null or p_version<1 or p_patch is null or jsonb_typeof(p_patch)<>'object' or p_patch='{}'::jsonb
 or exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('summary','status','assignee'))
 or (p_patch ? 'summary' and jsonb_typeof(p_patch->'summary')<>'object') then raise exception 'MATES_INVALID'; end if;
 req:=jsonb_build_object('trip',p_trip,'id',p_id,'version',p_version,'patch',p_patch,'grant',p_grant);
 perform pg_advisory_xact_lock(hashtextextended(public.app_current_member_id()::text||p_request::text,607));
 select * into prior from app_mates.proposals where actor=public.app_current_member_id() and request_id=p_request;
 if found then
  if prior.input<>req then raise exception 'MATES_REPLAY_MISMATCH'; end if;
  return jsonb_build_object('id',prior.id,'status',prior.state,'result',prior.result);
 end if;
 select * into item from app_mates.items where trip_id=p_trip and id=p_id for share;
 if not found or item.version<>p_version then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
 next_value:=jsonb_build_object('kind',item.kind,'summary',item.summary||coalesce(p_patch->'summary','{}'),'status',item.status,'assignee',item.assignee)||(p_patch-'summary');
 if item.source_id is not null and item.summary is distinct from next_value->'summary' then raise exception 'MATES_SOURCE_EDIT_REQUIRED'; end if;
 if item.source_id is null then
 perform app_mates.validate(item.kind,next_value->'summary');
 for url_key in select unnest(array['website_url','map_url']) loop
 if next_value->'summary' ? url_key then next_value:=jsonb_set(next_value,array['summary',url_key],to_jsonb(app_mates.clean_url(next_value#>>array['summary',url_key],url_key='map_url'))); end if; end loop;
 end if;
 if next_value->>'status' is null or next_value->>'status' not in ('pending','booked','cancelled')
 or (next_value->'assignee'<>'null'::jsonb and jsonb_typeof(next_value->'assignee')<>'string') then raise exception 'MATES_INVALID'; end if;
 if nullif(next_value->>'assignee','') is not null and not app_mates.participant(p_trip,(next_value->>'assignee')::uuid) then raise exception 'MATES_ASSIGNEE'; end if;
 insert into app_mates.proposals(trip_id,actor,user_id,grant_id,request_id,item_id,expected_version,input,before_data,value)
 values(p_trip,public.app_current_member_id(),auth.uid(),p_grant,p_request,p_id,p_version,req,to_jsonb(item),next_value) returning * into prior;
 return jsonb_build_object('id',prior.id,'status','pending','result',null);
end $$;
-- Repair data retained by earlier URL policies before source reconciliation can
-- snapshot it. Walk all stored payloads, including replay inputs and nested
-- proposal results. Preserve accepted URLs and every non-URL field verbatim.
-- Empty strings keep repaired summaries valid for subsequent writes/undo.
-- This is an in-place privacy repair: never audit the rejected values.
create or replace function app_mates.scrub_stored_urls(v jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare k text; child jsonb; result jsonb; begin
 if jsonb_typeof(v)='object' then
 result:='{}'::jsonb;
 for k,child in select * from jsonb_each(v) loop
 if k in ('website_url','map_url') and child<>'null'::jsonb and
 (jsonb_typeof(child)<>'string' or app_mates.clean_url(child#>>'{}',k='map_url') is null) then
 child:='""'::jsonb;
 else child:=app_mates.scrub_stored_urls(child); end if;
 result:=result||jsonb_build_object(k,child);
 end loop;
 return result;
 elsif jsonb_typeof(v)='array' then
 select coalesce(jsonb_agg(app_mates.scrub_stored_urls(e.value) order by e.ordinality),'[]'::jsonb)
 into result from jsonb_array_elements(v) with ordinality e;
 return result;
 end if;
 return v;
end $$;
update app_mates.items set summary=app_mates.scrub_stored_urls(summary)
 where summary is distinct from app_mates.scrub_stored_urls(summary);
update app_mates.history set request=app_mates.scrub_stored_urls(request),
 before_data=app_mates.scrub_stored_urls(before_data),after_data=app_mates.scrub_stored_urls(after_data)
 where (request,before_data,after_data) is distinct from
 (app_mates.scrub_stored_urls(request),app_mates.scrub_stored_urls(before_data),app_mates.scrub_stored_urls(after_data));
update app_mates.proposals set input=app_mates.scrub_stored_urls(input),
 before_data=app_mates.scrub_stored_urls(before_data),value=app_mates.scrub_stored_urls(value),result=app_mates.scrub_stored_urls(result)
 where (input,before_data,value,result) is distinct from
 (app_mates.scrub_stored_urls(input),app_mates.scrub_stored_urls(before_data),app_mates.scrub_stored_urls(value),app_mates.scrub_stored_urls(result));
drop function app_mates.scrub_stored_urls(jsonb);

-- Reconcile only already-linked items after a rollback or missed trigger period.
-- sync_source preserves item-only status/assignee and never touches planners.
select app_mates.sync_source('flight',to_jsonb(f))
 from public.flight_segments f join app_mates.items i on i.kind='flight' and i.source_id=f.id;
select app_mates.sync_source('lodging',to_jsonb(l))
 from public.lodging_stays l join app_mates.items i on i.kind='lodging' and i.source_id=l.id;


-- Match source DELETE semantics for rows removed while sync triggers were off.
-- Retain the last public summary/link and collaboration fields; bump the version
-- once so stale writes/proposals/undo cannot silently revive a deleted source.
update app_mates.items i set status='cancelled',version=version+1
 where source_id is not null and status<>'cancelled' and
 ((kind='flight' and not exists(select 1 from public.flight_segments f where f.id=i.source_id))
 or (kind='lodging' and not exists(select 1 from public.lodging_stays l where l.id=i.source_id)));

revoke all on all functions in schema app_mates from public,anon,authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='ai_unified_writer') then
  grant usage on schema app_mates to ai_unified_writer;
  grant execute on function app_mates.unified_undo_cleanup(uuid,uuid),app_mates.source_summary(text,jsonb) to ai_unified_writer;
 end if;
end $$;
revoke all on function public.app_mates_tidy_preview(uuid),public.app_mates_tidy(uuid,jsonb,uuid) from public,anon;
grant execute on function public.app_mates_tidy_preview(uuid),public.app_mates_tidy(uuid,jsonb,uuid) to authenticated;
do $$ begin
 if to_regprocedure('ai_unified.install_dependency_guards()') is not null then perform ai_unified.install_dependency_guards();end if;
end $$;
commit;
