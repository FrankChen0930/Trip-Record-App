begin;
drop trigger if exists shared_booking_sync on public.flight_segments;
drop trigger if exists shared_booking_sync on public.lodging_stays;
drop function if exists app_mates.unified_undo_cleanup(uuid,uuid);
drop function if exists app_mates.unified_undo_source(uuid,text,uuid);

drop function if exists public.app_mates_tidy(uuid,jsonb,uuid);
drop function if exists public.app_mates_tidy_preview(uuid);
create or replace function app_mates.participant(p_trip uuid,p_member uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_participants p join public.trip_members m on m.id=p.member_id
 where p.trip_id=p_trip and p.member_id=p_member and m.status='active' and m.user_id is not null)
$$;
create or replace function app_mates.assert_participant(p_trip uuid,p_lock boolean default false) returns void
language plpgsql security definer set search_path='' as $$ begin
 if p_lock then
 -- Membership revocation/status changes serialize with accepted writes.
 perform p.member_id from public.trip_participants p join public.trip_members m on m.id=p.member_id
 where p.trip_id=p_trip and p.member_id=public.app_current_member_id() and m.status='active' and m.user_id=auth.uid() for share of p,m;
 if not found then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 end if;
 if not app_mates.allowed(p_trip) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
end $$;
create or replace function app_mates.public_url(p_url text,p_map boolean) returns boolean
language sql immutable set search_path='' as $$
 select p_url is null or p_url='' or (length(p_url)<=300 and case when p_map then
 p_url ~ '^https://(www[.])?google[.]com/maps/(search|place)/[A-Za-z一-龥][A-Za-z一-龥 _+.,-]{0,150}/?$'
 else p_url ~ '^https://[a-zA-Z][a-zA-Z0-9-]*([.][a-zA-Z0-9-]+){1,3}/?$'
 and not exists(select 1 from regexp_split_to_table(regexp_replace(regexp_replace(p_url,'^https://',''),'/$',''),'[.]') label
 where length(label)>63 or label !~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$'
 or label ~* '^[a-f0-9]{8,}$'
 or (length(label)>=12 and label ~ '[A-Za-z]' and label ~ '[0-9]')
 or (length(label)>=12 and label ~ '[a-z]' and label ~ '[A-Z]')
 or length(label)>=24)
 and p_url !~* '(manage|order|reservation|account|login|auth|checkout|payment|secure|token|session|admin|private)' end)
$$;
create or replace function public.app_mates_read(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 perform app_mates.assert_participant(p_trip);
 return jsonb_build_object('me',public.app_current_member_id(),
 'organizer',public.app_can_manage_trip(p_trip),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'nickname',case when m.nickname ~ '(@|[[:cntrl:]])' or length(regexp_replace(m.nickname,'[^0-9]','','g'))>=7 then '旅伴' else left(m.nickname,60) end) order by m.id),'[]') from public.trip_participants p join public.trip_members m on m.id=p.member_id where p.trip_id=p_trip and app_mates.participant(p_trip,m.id)),
 'planner',coalesce((select jsonb_build_object('member_id',case when app_mates.participant(p_trip,member_id) then member_id end,'version',version) from app_mates.planners where trip_id=p_trip),'{"member_id":null,"version":0}'::jsonb),
 'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('assignee',case when app_mates.participant(p_trip,i.assignee) then i.assignee end) order by i.id),'[]') from app_mates.items i where trip_id=p_trip),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'entity_id',h.entity_id,'entity_kind',h.entity_kind,'actor',h.actor,'origin',h.origin,'source',h.origin,'confirmed_at',h.confirmed_at,'before',h.before_data,'after',h.after_data) order by h.confirmed_at desc),'[]') from app_mates.history h where h.trip_id=p_trip),
 'invites',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'expires_at',i.expires_at,'used_count',i.used_count,'revoked_at',i.revoked_at)),'[]') from app_mates.invites m join public.invitations i on i.id=m.id where m.trip_id=p_trip and public.app_can_manage_trip(p_trip)));
end $$;
create or replace function app_mates.apply_write(p_trip uuid,p_id uuid,p_version integer,p_request uuid,p_origin text,p_value jsonb,p_confirm boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=public.app_current_member_id(); old app_mates.items; next app_mates.items; h app_mates.history; request jsonb; begin
 perform app_mates.assert_participant(p_trip,true);
 if p_confirm is distinct from true or p_request is null or p_origin is null or p_origin not in ('manual','paste','share','ai') or p_version is null or p_value is null or jsonb_typeof(p_value)<>'object' or exists(select 1 from jsonb_object_keys(p_value) k where k not in ('kind','summary','status','assignee')) then raise exception 'MATES_INVALID'; end if;
 -- Validate before retaining any request in history.
 perform app_mates.validate(p_value->>'kind',p_value->'summary');
 if coalesce(p_value#>>'{summary,website_url}','')<>'' then
  p_value:=jsonb_set(p_value,'{summary,website_url}',to_jsonb(lower(rtrim(p_value#>>'{summary,website_url}','/'))||'/'));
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
  if old.kind<>p_value->>'kind' then raise exception 'MATES_INVALID'; end if;
  update app_mates.items set summary=p_value->'summary',status=p_value->>'status',assignee=nullif(p_value->>'assignee','')::uuid,version=version+1 where id=p_id returning * into next;
 end if;
 insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,before_data,after_data)
 values(p_trip,next.id,'item',v_actor,p_request,p_origin,request,case when old.id is not null then to_jsonb(old) end,to_jsonb(next)) returning * into h;
 return jsonb_build_object('id',next.id,'version',next.version,'history_id',h.id);
end $$;
create or replace function public.app_mates_share(p_trip uuid,p_kind text,p_source uuid,p_request uuid,p_summary jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 perform app_mates.assert_participant(p_trip,true);
 if p_kind='flight' then
  if not exists(select 1 from public.flight_segments where id=p_source and trip_id=p_trip and created_by=public.app_current_member_id()) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 elsif p_kind='lodging' then
  if not exists(select 1 from public.lodging_stays s join public.lodging_stay_members m on m.stay_id=s.id where s.id=p_source and s.trip_id=p_trip and m.member_id=public.app_current_member_id()) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 else raise exception 'MATES_INVALID'; end if;
 return public.app_mates_write(p_trip,null,0,p_request,'share',jsonb_build_object('kind',p_kind,'summary',p_summary,'status','pending','assignee',null),true);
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
  if not exists(select 1 from public.trip_participants where trip_id=trip and member_id=member) then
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
create or replace function public.app_mates_propose(p_trip uuid,p_id uuid,p_version integer,p_request uuid,p_patch jsonb,p_grant uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item app_mates.items; prior app_mates.proposals; next_value jsonb; req jsonb; begin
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
 perform app_mates.validate(item.kind,next_value->'summary');
 if coalesce(next_value#>>'{summary,website_url}','')<>'' then
  next_value:=jsonb_set(next_value,'{summary,website_url}',to_jsonb(lower(rtrim(next_value#>>'{summary,website_url}','/'))||'/'));
 end if;
 if next_value->>'status' is null or next_value->>'status' not in ('pending','booked','cancelled')
 or (next_value->'assignee'<>'null'::jsonb and jsonb_typeof(next_value->'assignee')<>'string') then raise exception 'MATES_INVALID'; end if;
 if nullif(next_value->>'assignee','') is not null and not app_mates.participant(p_trip,(next_value->>'assignee')::uuid) then raise exception 'MATES_ASSIGNEE'; end if;
 insert into app_mates.proposals(trip_id,actor,user_id,grant_id,request_id,item_id,expected_version,input,before_data,value)
 values(p_trip,public.app_current_member_id(),auth.uid(),p_grant,p_request,p_id,p_version,req,to_jsonb(item),next_value) returning * into prior;
 return jsonb_build_object('id',prior.id,'status','pending','result',null);
end $$;
commit;
