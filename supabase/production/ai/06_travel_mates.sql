-- Shared App collaboration and proposals. Original bookings and migrations 01–05 stay intact.
begin;
do $migration$ begin
 if to_regclass('app_mates.production_v1') is not null then return; end if;
 if to_regnamespace('app_mates') is not null then raise exception 'UNRECOGNIZED_MATES_SCHEMA'; end if;
 execute $install$
create schema app_mates;
revoke all on schema app_mates from public,anon,authenticated;
grant usage on schema app_mates to authenticated;

create table if not exists app_mates.items (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
 kind text not null check(kind in ('flight','lodging')), summary jsonb not null,
 status text not null default 'pending' check(status in ('pending','booked','cancelled')),
 assignee uuid references public.trip_members(id), version integer not null default 1 check(version>0)
);
create index if not exists mates_items_trip on app_mates.items(trip_id);
create table if not exists app_mates.planners (
 trip_id uuid primary key references public.trips(id), member_id uuid references public.trip_members(id), version integer not null default 1
);
create table if not exists app_mates.history (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
 entity_id uuid not null, entity_kind text not null check(entity_kind in ('item','planner')),
 actor uuid not null references public.trip_members(id), request_id uuid not null,
 origin text not null check(origin in ('manual','paste','share','undo','ai')), confirmed_at timestamptz not null default clock_timestamp(),
 request jsonb not null, before_data jsonb, after_data jsonb not null,
 unique(trip_id,actor,request_id)
);
create table if not exists app_mates.invites (
 id uuid primary key references public.invitations(id), trip_id uuid not null references public.trips(id)
);
-- Association checks deliberately exclude legacy/group editors and organizer shortcuts.
create or replace function app_mates.participant(p_trip uuid,p_member uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_participants p join public.trip_members m on m.id=p.member_id
 where p.trip_id=p_trip and p.member_id=p_member and m.status='active' and m.user_id is not null)
$$;
create or replace function app_mates.allowed(p_trip uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.app_is_active_member() and app_mates.participant(p_trip,public.app_current_member_id())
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
create or replace function app_mates.validate(p_kind text,p_summary jsonb) returns void
language plpgsql set search_path='' as $$ declare k text; v jsonb; allowed text[]; begin
 if p_summary is null or jsonb_typeof(p_summary)<>'object' then raise exception 'MATES_INVALID'; end if;
 allowed:=case p_kind when 'flight' then array['name','flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','arr_local','dep_tz','arr_tz']
 when 'lodging' then array['name','address','description','map_url','website_url','check_in','check_out'] end;
 if allowed is null or not (p_summary ? 'name') or coalesce(length(btrim(p_summary->>'name')),0) not between 1 and 100 or (p_summary->>'name') ~ '[|｜]' then raise exception 'MATES_INVALID'; end if;
 for k,v in select * from jsonb_each(p_summary) loop
  if not k=any(allowed) or jsonb_typeof(v)<>'string' or length(v#>>'{}')>300 or
   (k in ('name','address','description') and (
    (v#>>'{}') ~* '([0-9][ ()+./-]*){8}|[A-Z][0-9]{7,}|booking|order|confirmation|PNR|訂位|訂單|確認碼|付款|刷卡|信用卡|NT[$]|[$€£¥₩]|(USD|TWD|NTD|JPY|KRW|EUR|GBP)[[:space:]]*[0-9]|[0-9][[:space:]]*(元|圓|USD|TWD|NTD|JPY|KRW|EUR|GBP)|[A-Za-z0-9_-]{16,}'
    or exists(select 1 from regexp_split_to_table(v#>>'{}','[^A-Za-z0-9]') word where length(word)>=10 and word ~ '[A-Za-z]' and word ~ '[0-9]'))) or
   (v#>>'{}') ~* '(@|https?://|www[.]|[0-9]{7}|[A-Z][0-9]{8}|passport|護照|訂位代碼|訂單編號|booking.?code|qr.?code|credit.?card|信用卡)' and k not in ('map_url','website_url')
   or (v#>>'{}') ~ '[[:cntrl:]]' then raise exception 'MATES_PRIVATE_OR_INVALID'; end if;
 end loop;
 if p_kind='flight' and exists(select 1 from jsonb_each_text(p_summary) f where
 (f.key in ('dep_terminal','arr_terminal') and f.value !~ '^[A-Za-z0-9]{0,8}$') or
 (f.key in ('dep_airport','arr_airport') and f.value !~ '^[A-Za-z]{3,4}$') or
 (f.key='flight_no' and f.value !~ '^[A-Za-z0-9]{2,8}$')) then raise exception 'MATES_PRIVATE_OR_INVALID'; end if;
 if p_kind='lodging' then
  if not coalesce((p_summary->>'check_in') ~ '^\d{4}-\d{2}-\d{2}$',false) or not coalesce((p_summary->>'check_out') ~ '^\d{4}-\d{2}-\d{2}$',false)
   or (p_summary->>'check_out')::date <= (p_summary->>'check_in')::date then raise exception 'MATES_INVALID'; end if;
  if not app_mates.public_url(p_summary->>'map_url',true) or not app_mates.public_url(p_summary->>'website_url',false) then raise exception 'MATES_PUBLIC_URL_REQUIRED'; end if;
 else
  if not coalesce((p_summary->>'dep_local') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$',false)
   or not coalesce((p_summary->>'arr_local') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$',false)
   or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_summary->>'dep_tz')
   or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_summary->>'arr_tz')
   or coalesce(length(p_summary->>'flight_no'),0)=0 or coalesce(length(p_summary->>'dep_airport'),0)=0 or coalesce(length(p_summary->>'arr_airport'),0)=0
   then raise exception 'MATES_INVALID'; end if;
  if ((p_summary->>'arr_local')::timestamp at time zone (p_summary->>'arr_tz')) <= ((p_summary->>'dep_local')::timestamp at time zone (p_summary->>'dep_tz')) then raise exception 'MATES_INVALID'; end if;
 end if;
end $$;

alter table app_mates.items enable row level security;
alter table app_mates.planners enable row level security;
alter table app_mates.history enable row level security;
alter table app_mates.invites enable row level security;
create policy participant_read on app_mates.items for select to authenticated using(app_mates.allowed(trip_id));
create policy participant_read on app_mates.planners for select to authenticated using(app_mates.allowed(trip_id));
create policy participant_read on app_mates.history for select to authenticated using(app_mates.allowed(trip_id));
-- No client table privileges: RPC projections also hide stale assignees and internal receipts.
revoke all on all tables in schema app_mates from public,anon,authenticated;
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

-- One transaction, identical participant/version checks for manual and pasted proposals.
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
create function public.app_mates_write(p_trip uuid,p_id uuid,p_version integer,p_request uuid,p_origin text,p_value jsonb,p_confirm boolean) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 if p_origin is null or p_origin not in ('manual','paste','share') then raise exception 'MATES_INVALID'; end if;
 return app_mates.apply_write(p_trip,p_id,p_version,p_request,p_origin,p_value,p_confirm);
end $$;
create or replace function public.app_mates_planner(p_trip uuid,p_member uuid,p_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old app_mates.planners; next app_mates.planners; h app_mates.history; v_actor uuid:=public.app_current_member_id(); req jsonb; begin
 perform app_mates.assert_participant(p_trip,true);
 if p_request is null or p_version is null or (p_member is not null and not app_mates.participant(p_trip,p_member)) then raise exception 'MATES_ASSIGNEE'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 perform app_mates.assert_participant(p_trip,true);
 req:=jsonb_build_object('planner',p_member,'version',p_version);
 select * into h from app_mates.history hx where hx.trip_id=p_trip and hx.actor=v_actor and hx.request_id=p_request;
 if found then
  if h.request<>req then raise exception 'MATES_REPLAY_MISMATCH'; end if;
  return jsonb_build_object('history_id',h.id);
 end if;
 select * into old from app_mates.planners where trip_id=p_trip for update;
 if coalesce(old.version,0)<>p_version then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
 insert into app_mates.planners(trip_id,member_id,version) values(p_trip,p_member,1)
 on conflict(trip_id) do update set member_id=excluded.member_id,version=app_mates.planners.version+1 returning * into next;
 insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,before_data,after_data)
 values(p_trip,p_trip,'planner',v_actor,p_request,'manual',req,case when old.trip_id is not null then to_jsonb(old) end,to_jsonb(next)) returning * into h;
 return jsonb_build_object('history_id',h.id);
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

-- Explicit legacy sharing is a reviewed payload, never an automatic copy of a booking.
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

create or replace function public.app_mates_invite(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ declare tid uuid:=gen_random_uuid(); token text; gid uuid; begin
 perform app_mates.assert_participant(p_trip,true);
 if not public.app_can_manage_trip(p_trip) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 select group_id into gid from public.trips where id=p_trip;
 token:='m_'||encode(extensions.gen_random_bytes(32),'hex');
 insert into public.invitations(id,token_hash,target_type,group_id,trip_id,mode,expires_at,max_uses,created_by)
 values(tid,extensions.digest(token,'sha256'),'trip',gid,p_trip,'quick',clock_timestamp()+interval '7 days',1,public.app_current_member_id());
 insert into app_mates.invites values(tid,p_trip);
 perform app_phase1.audit('mates.invitation.created','invitation',tid);
 return jsonb_build_object('id',tid,'token',token);
end $$;
create or replace function public.app_mates_revoke_invite(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$ declare t uuid; begin
 select trip_id into t from app_mates.invites where id=p_id;
 perform app_mates.assert_participant(t,true);
 if not public.app_can_manage_trip(t) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 update public.invitations set revoked_at=clock_timestamp() where id=p_id;
 perform app_phase1.audit('mates.invitation.revoked','invitation',p_id);
end $$;
create or replace function public.app_mates_accept(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i public.invitations; mid uuid; receipt boolean; begin
 if auth.uid() is null or app_phase1.google_email(auth.uid()) is null then raise exception 'GOOGLE_VERIFIED_REQUIRED' using errcode='42501'; end if;
 select inv.* into i from public.invitations inv join app_mates.invites m on m.id=inv.id where inv.token_hash=extensions.digest(p_token,'sha256') for update of inv;
 if not found then raise exception 'INVITE_INVALID'; end if;
 lock table public.trip_members in share row exclusive mode;
 perform app_phase1.assert_live(i);
 if not app_mates.participant(i.trip_id,i.created_by) or not exists(select 1 from public.trips where id=i.trip_id and organizer_member_id=i.created_by) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 if (select count(*) from public.trip_members where user_id=auth.uid())>1 then raise exception 'BINDING_CONFLICT'; end if;
 select id into mid from public.trip_members where user_id=auth.uid();
 if mid is not null and not public.app_is_active_member() then raise exception 'MEMBER_INACTIVE' using errcode='42501'; end if;
 select exists(select 1 from public.invitation_receipts where invitation_id=i.id and user_id=auth.uid()) into receipt;
 if receipt then
  -- A receipt must never re-admit a removed participant.
  if not app_mates.participant(i.trip_id,mid) then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
  return jsonb_build_object('status','already_joined','memberId',mid,'tripId',i.trip_id);
 end if;
 if i.used_count>=i.max_uses then raise exception 'INVITE_FULL'; end if;
 if mid is null then insert into public.trip_members(nickname,user_id,status) values('新旅伴',auth.uid(),'active') returning id into mid; end if;
 insert into public.trip_participants(trip_id,member_id,kind,added_by) values(i.trip_id,mid,'one_off',i.created_by) on conflict do nothing;
 insert into public.invitation_receipts(invitation_id,user_id,member_id) values(i.id,auth.uid(),mid);
 update public.invitations set used_count=used_count+1 where id=i.id;
 perform app_phase1.audit('mates.invitation.joined','invitation',i.id);
 return jsonb_build_object('status','joined','memberId',mid,'tripId',i.trip_id);
end $$;

-- Existing-item proposals shared by App WebMCP and remote operations.
create table app_mates.proposals (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips,
 actor uuid not null references public.trip_members, user_id uuid not null,
 grant_id uuid references ai_connect.grants, request_id uuid not null,
 item_id uuid not null references app_mates.items, expected_version integer not null,
 input jsonb not null, before_data jsonb not null, value jsonb not null,
 state text not null default 'pending' check(state in ('pending','cancelled','applied')),
 result jsonb, expires_at timestamptz not null default clock_timestamp()+interval '1 day',
 unique(actor,request_id)
);
alter table app_mates.proposals enable row level security;
revoke all on app_mates.proposals from public,anon,authenticated;

create function app_mates.assert_grant(p_grant uuid,p_trip uuid,p_op text) returns void
language plpgsql security definer set search_path='' as $$ begin
 if p_grant is null then return; end if;
 perform g.id from ai_connect.grants g join ai_connect.clients c on c.id=g.client_id
 where g.id=p_grant and g.user_id=auth.uid() and g.member_id=public.app_current_member_id()
 and g.revoked_at is null and g.expires_at>clock_timestamp() and c.enabled
 and p_op=any(g.operations) and p_trip=any(public.ai_connect_effective_trips(g.id)) for share of g,c;
 if not found then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
end $$;
create function public.app_mates_shared_summary(p_trip uuid,p_grant uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$ declare s jsonb; begin
 perform app_mates.assert_participant(p_trip,true);
 perform app_mates.assert_grant(p_grant,p_trip,'get_shared_summary');
 s:=public.app_mates_read(p_trip);
 return jsonb_build_object('tripId',p_trip,'participants',s->'participants','planner',s->'planner','items',s->'items');
end $$;
create function public.app_mates_propose(p_trip uuid,p_id uuid,p_version integer,p_request uuid,p_patch jsonb,p_grant uuid default null) returns jsonb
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
create function public.app_mates_proposal(p_trip uuid,p_id uuid,p_action text default 'read') returns jsonb
language plpgsql security definer set search_path='' as $$
declare p app_mates.proposals; r jsonb; begin
 perform app_mates.assert_participant(p_trip,true);
 select * into p from app_mates.proposals where id=p_id and trip_id=p_trip and actor=public.app_current_member_id() and user_id=auth.uid() for update;
 if not found then raise exception 'MATES_FORBIDDEN' using errcode='42501'; end if;
 perform app_mates.assert_grant(p.grant_id,p_trip,'propose_shared_update');
 if p_action is null or p_action not in ('read','confirm','cancel') then raise exception 'MATES_INVALID'; end if;
 if p_action='cancel' and p.state='pending' then
  update app_mates.proposals set state='cancelled' where id=p.id; p.state:='cancelled';
 elsif p_action='confirm' then
  if p.state='cancelled' or (p.state='pending' and p.expires_at<=clock_timestamp()) then raise exception 'MATES_PROPOSAL_EXPIRED'; end if;
  if p.state='pending' then
   r:=app_mates.apply_write(p_trip,p.item_id,p.expected_version,p.id,'ai',p.value,true);
   update app_mates.proposals set state='applied',result=r where id=p.id; p.state:='applied';p.result:=r;
  end if;
 end if;
 return jsonb_build_object('id',p.id,'tripId',p.trip_id,'status',p.state,'before',p.before_data,'value',p.value,'expiresAt',p.expires_at,'result',p.result,'participants',public.app_mates_shared_summary(p_trip)->'participants');
end $$;

-- Preserve the old routines exactly for local/operator rollback.
create table app_mates.routine_baseline(signature text primary key,definition text not null);
insert into app_mates.routine_baseline select p.oid::regprocedure::text,pg_get_functiondef(p.oid)
 from pg_proc p where p.oid in ('public.ai_connect_activate(text)'::regprocedure,'public.ai_connect_proposals_supported()'::regprocedure);
revoke all on app_mates.routine_baseline from public,anon,authenticated;
alter table ai_connect.grants drop constraint ai_create_operations;
alter table ai_connect.grants add constraint ai_create_operations check(cardinality(operations) between 1 and 15 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging','add_expense','get_shared_summary','propose_shared_update']::text[]);
-- New collaboration grants coexist with existing client grants. Old reconsent semantics stay intact.
do $$ declare def text; begin
 select definition into def from app_mates.routine_baseline where signature='ai_connect_activate(text)';
 if def is null then select definition into def from app_mates.routine_baseline where signature='public.ai_connect_activate(text)'; end if;
 def:=replace(def,'id<>g.id and revoked_at is null','id<>g.id and revoked_at is null and not (g.operations && array[''get_shared_summary'',''propose_shared_update'']::text[])');
 execute def;
end $$;
-- Owner has no App-table privileges; discovery uses the presence of its own routine baseline.
create or replace function public.ai_connect_proposals_supported() returns text[] language sql stable security definer set search_path='' as $$
 select array['create_trip','add_flight','add_lodging','add_expense','propose_shared_update']::text[] || case when exists(select 1 from app_import.state where enabled) then array['add_candidates','create_plan_draft']::text[] else '{}'::text[] end
$$;

revoke all on all functions in schema app_mates from public,anon,authenticated;
-- Only needed if authenticated RLS SELECT is granted in a future audited migration.
grant execute on function app_mates.allowed(uuid) to authenticated;
do $$ declare r record; begin
 for r in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname like 'app_mates_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',r.signature);
  execute format('grant execute on function %s to authenticated',r.signature);
 end loop;
end $$;
create table app_mates.production_v1 (version integer primary key check(version=1));
insert into app_mates.production_v1 values(1);
revoke all on app_mates.production_v1 from public,anon,authenticated;
$install$;
end $migration$;
commit;
