-- Production copy. Source: supabase/phase4/20261226000100_recycle_bin.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- C08 / LOCAL ONLY. Retain rows and references; no physical purge capability.

create schema if not exists app_recycle;
revoke all on schema app_recycle from public,anon,authenticated;
create table if not exists app_recycle.state(singleton boolean primary key default true check(singleton),enabled boolean not null default true);
revoke all on app_recycle.state from public,anon,authenticated;
insert into app_recycle.state values(true,true) on conflict(singleton) do update set enabled=true;
create or replace function app_recycle.require_enabled() returns void language plpgsql security definer set search_path='' as $$ begin
 if not exists(select 1 from app_recycle.state where enabled) then raise exception 'RECYCLE_DISABLED' using errcode='42501'; end if;
end $$;
revoke all on function app_recycle.require_enabled() from public,anon,authenticated;
create table if not exists app_recycle.capabilities(tx bigint, tab text, target uuid, primary key(tx,tab,target));
revoke all on app_recycle.capabilities from public,anon,authenticated;
alter table public.trip_plan_snapshots add column if not exists restored_from uuid references public.trip_plan_snapshots(id);
create or replace function app_recycle.guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' and (new.deleted_at is not null or new.deleted_by is not null) then raise exception 'RECYCLE_RPC_REQUIRED' using errcode='42501'; end if;
 if tg_op='UPDATE' and (old.deleted_at is not null or new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by) and
 not exists(select 1 from app_recycle.capabilities where tx=txid_current() and tab=tg_table_name and target=old.id) then
  raise exception 'RECYCLE_RPC_REQUIRED' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function app_recycle.guard() from public,anon,authenticated;
do $$ declare tab text; begin
 foreach tab in array array['trip_bucket_list','trip_itinerary','trip_memos','trip_expenses','wallet_items'] loop
  execute format('alter table public.%I add column if not exists deleted_at timestamptz, add column if not exists deleted_by uuid references public.trip_members(id)',tab);
  execute format('drop policy if exists recycle_visible on public.%I',tab);
  execute format('create policy recycle_visible on public.%I as restrictive for all to authenticated,app_import_adapter using(deleted_at is null) with check(deleted_at is null)',tab);
  execute format('grant select(deleted_at,deleted_by) on public.%I to authenticated',tab);
  execute format('revoke delete on public.%I from authenticated',tab);
  execute format('drop trigger if exists recycle_guard on public.%I',tab);
  execute format('create trigger recycle_guard before insert or update on public.%I for each row execute function app_recycle.guard()',tab);
 end loop;
end $$;
create or replace function app_recycle.allowed(p_kind text,p_row jsonb) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.app_trip_writable((p_row->>'trip_id')::uuid) and
 case p_kind when 'memo' then p_row->>'member_id' is null or p_row->>'member_id'=public.app_current_member_id()::text
 when 'expense' then p_row->>'created_by'=public.app_current_member_id()::text
 when 'wallet' then p_row->>'created_by'=public.app_current_member_id()::text
 when 'candidate' then app_pretrip.candidate_allowed((p_row->>'trip_id')::uuid,p_row->>'category')
 when 'itinerary' then p_row->>'item_type'='activity' else false end,false)
$$;
revoke all on function app_recycle.allowed(text,jsonb) from public,anon,authenticated;
create or replace function app_recycle.check_refs(p_kind text,p_row jsonb) returns void language plpgsql security definer set search_path='' as $$
declare target uuid:=(p_row->>'id')::uuid; begin
 if p_kind='candidate' and (exists(select 1 from public.trip_itinerary where candidate_id=target and deleted_at is null)
 or exists(select 1 from public.trip_memos where import_data->>'candidate_id'=target::text and deleted_at is null)) then raise exception 'RECYCLE_REFERENCED'; end if;
 -- Participation and visits keep pointing at the retained row, so they never block a delete (R15);
 -- legacy per-item ticket status is money-adjacent and still does.
 if p_kind='itinerary' and exists(select 1 from public.trip_member_ticket_status where itinerary_id=target) then raise exception 'RECYCLE_REFERENCED'; end if;
 if p_kind='expense' and (p_row->>'payment_event_id' is not null or p_row->>'settlement_key' is not null or coalesce((p_row->>'is_transfer')::boolean,false)
 or exists(select 1 from public.trip_expenses where trip_id=(p_row->>'trip_id')::uuid and (is_transfer or settlement_key is not null))) then raise exception 'RECYCLE_PAYMENT_LOCKED'; end if;
 if p_kind='wallet' and (p_row->>'payment_status'<>'unpaid' or p_row->>'ticket_status'='used' or p_row->>'ref_id' is not null
 or exists(select 1 from public.booking_payment_events where ref_type='wallet_item' and ref_id=target)) then raise exception 'RECYCLE_PAYMENT_LOCKED'; end if;
 if p_kind='itinerary' and p_row->>'candidate_id' is not null and not exists(select 1 from public.trip_bucket_list where id=(p_row->>'candidate_id')::uuid and trip_id=(p_row->>'trip_id')::uuid and deleted_at is null) then raise exception 'RECYCLE_PARENT_DELETED'; end if;
end $$;
revoke all on function app_recycle.check_refs(text,jsonb) from public,anon,authenticated;
create or replace function public.app_recycle_write(p_kind text,p_id uuid,p_action text,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_tab text; r jsonb; trip uuid; v integer; begin
 perform app_phase1.require_operations();
 perform app_recycle.require_enabled();
 v_tab:=case p_kind when 'candidate' then 'trip_bucket_list' when 'itinerary' then 'trip_itinerary' when 'memo' then 'trip_memos' when 'expense' then 'trip_expenses' when 'wallet' then 'wallet_items' end;
 if v_tab is null or p_action is null or p_action not in ('delete','restore') then raise exception 'RECYCLE_INVALID'; end if;
 execute format('select trip_id from public.%I where id=$1',v_tab) into trip using p_id;
 perform 1 from public.trip_members where user_id=auth.uid() for share;
 select version into v from public.trips where id=trip for update;
 perform app_phase1.require_operations();
 perform app_recycle.require_enabled();
 execute format('select to_jsonb(r) from public.%I r where id=$1 for update',v_tab) into r using p_id;
 if not app_recycle.allowed(p_kind,r) then raise exception 'RECYCLE_FORBIDDEN' using errcode='42501'; end if;
 if p_version is distinct from v then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 if p_action='restore' and (r->>'deleted_at' is null or (r->>'deleted_at')::timestamptz+interval '30 days'<=now()) then raise exception 'RECYCLE_EXPIRED_OR_ACTIVE'; end if;
 if p_action='delete' and r->>'deleted_at' is not null then raise exception 'RECYCLE_ALREADY_DELETED'; end if;
 perform app_recycle.check_refs(p_kind,r);
 insert into app_recycle.capabilities values(txid_current(),v_tab,p_id);
 execute format('update public.%I set deleted_at=$2,deleted_by=$3 where id=$1',v_tab)
 using p_id,case when p_action='delete' then now() end,case when p_action='delete' then public.app_current_member_id() end;
 delete from app_recycle.capabilities where tx=txid_current() and capabilities.tab=v_tab and target=p_id;
 -- All entity kinds advance the same trip CAS, including memo/expense/wallet.
 update public.trips set name=name where id=trip returning version into v;
 perform app_phase1.audit('recycle.'||p_action,p_kind,p_id);
 return jsonb_build_object('id',p_id,'version',v);
end $$;
create or replace function public.app_recycle_list(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb:='[]'; tab text; kind text; items jsonb; begin
 perform app_phase1.require_operations();
 perform app_recycle.require_enabled();
 if not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'RECYCLE_FORBIDDEN' using errcode='42501'; end if;
 foreach kind in array array['candidate','itinerary','memo','expense','wallet'] loop
  tab:=case kind when 'candidate' then 'trip_bucket_list' when 'itinerary' then 'trip_itinerary' when 'memo' then 'trip_memos' when 'expense' then 'trip_expenses' else 'wallet_items' end;
  execute format('select coalesce(jsonb_agg(jsonb_build_object(''id'',id,''kind'',$2,''title'',coalesce(to_jsonb(r)->>''title'',to_jsonb(r)->>''location'',to_jsonb(r)->>''item_name'',''未命名''),''deleted_at'',deleted_at,''expires_at'',deleted_at+interval ''30 days'')),''[]'') from public.%I r where trip_id=$1 and deleted_at is not null and deleted_at+interval ''30 days''>now() and app_recycle.allowed($2,to_jsonb(r))',tab) into items using p_trip,kind;
  result:=result||items;
 end loop;
 return result;
end $$;
-- Restore into a new plan: old rows, shared bookings, expenses and visits retain IDs.
-- Save both the displaced formal version and a new version with its source link.
create or replace function public.app_restore_plan_snapshot(p_trip uuid,p_snapshot uuid,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips; s public.trip_plan_snapshots; pid uuid; item jsonb; r public.trip_itinerary; result uuid; begin
 perform app_phase1.require_operations();
 perform app_recycle.require_enabled();
 perform 1 from public.trip_members where user_id=auth.uid() for share;
 select * into t from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 perform app_recycle.require_enabled();
 if not coalesce(public.app_trip_role(p_trip)='organizer' and public.app_trip_writable(p_trip),false) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 if p_version is distinct from t.version then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 select * into s from public.trip_plan_snapshots where id=p_snapshot and trip_id=p_trip;
 if not found then raise exception 'SNAPSHOT_NOT_FOUND'; end if;
 insert into public.trip_plan_snapshots(trip_id,plan_id,version,items)
 select p_trip,t.active_plan_id,t.version,coalesce(jsonb_agg(to_jsonb(i)),'[]') from public.trip_itinerary i
 where i.trip_id=p_trip and i.plan_id=t.active_plan_id and i.item_type='activity' and i.deleted_at is null;
 insert into public.trip_plans(trip_id,name) values(p_trip,'復原 '||gen_random_uuid()::text) returning id into pid;
 for item in select value from jsonb_array_elements(s.items) loop
  if item->>'item_type'<>'activity' or item->>'trip_id' is distinct from p_trip::text then raise exception 'SNAPSHOT_INVALID'; end if;
  if (item->>'day')::integer<0 or (item->>'day')::integer>coalesce(t.end_date-t.start_date+1,1) then raise exception 'DAY_OUT_OF_RANGE'; end if;
  if item->>'deleted_at' is not null then continue; end if;
  perform app_recycle.check_refs('itinerary',item-'id');
  r:=jsonb_populate_record(null::public.trip_itinerary,item);
  insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,start_time,end_time,location,item_type,transport_type,note,map_url,lat,lng,place_id,link,phone_number,opening_hours,import_data)
  values(p_trip,pid,r.candidate_id,r.day,r.start_time,r.end_time,r.location,'activity',r.transport_type,r.note,r.map_url,r.lat,r.lng,r.place_id,r.link,r.phone_number,r.opening_hours,coalesce(r.import_data,'{}'::jsonb));
 end loop;
 update public.trips set active_plan_id=pid where id=p_trip;
 insert into public.trip_plan_snapshots(trip_id,plan_id,version,items,restored_from)
 select p_trip,pid,(select version from public.trips where id=p_trip),coalesce(jsonb_agg(to_jsonb(i)),'[]'),s.id from public.trip_itinerary i where i.plan_id=pid returning id into result;
 perform app_phase1.audit('plan.snapshot_restored','trip',p_trip);
 return jsonb_build_object('id',result,'plan_id',pid,'version',(select version from public.trips where id=p_trip));
end $$;
revoke all on function public.app_recycle_write(text,uuid,text,integer),public.app_recycle_list(uuid),public.app_restore_plan_snapshot(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.app_recycle_write(text,uuid,text,integer),public.app_recycle_list(uuid),public.app_restore_plan_snapshot(uuid,uuid,integer) to authenticated;

create or replace function public.app_formal_itinerary(p_trip uuid) returns setof public.trip_itinerary
language sql stable security invoker set search_path='' as $$
 select i.* from public.trip_itinerary i join public.trips t on t.id=i.trip_id
 where i.deleted_at is null and i.trip_id=p_trip and (i.plan_id is null or i.plan_id=t.active_plan_id) order by i.day,i.start_time
$$;

create or replace function public.app_formal_itineraries(p_trips uuid[]) returns setof public.trip_itinerary
language sql stable security invoker set search_path='' as $$
 select i.* from public.trip_itinerary i join public.trips t on t.id=i.trip_id
 where i.deleted_at is null and i.trip_id=any(p_trips) and (i.plan_id is null or i.plan_id=t.active_plan_id)
$$;

create or replace function public.app_pretrip_items(p_trip uuid) returns setof public.trip_itinerary
language sql stable security definer set search_path='' as $$
 select i.* from public.trip_itinerary i where i.deleted_at is null and i.trip_id=p_trip and i.item_type='activity' and app_pretrip.enabled(p_trip)
$$;

create or replace function public.app_update_formal_transport(p_trip uuid,p_transport text) returns setof uuid
language sql volatile security invoker set search_path='' as $$
 update public.trip_itinerary i set transport_type=p_transport from public.trips t
 where i.deleted_at is null and i.trip_id=p_trip and t.id=i.trip_id and (i.plan_id is null or i.plan_id=t.active_plan_id) returning i.id
$$;

create or replace function public.app_pretrip_write(p_trip uuid,p_action text,p_data jsonb,p_expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips; mid uuid; cid uuid; pid uuid; lid uuid; result uuid; c public.trip_bucket_list; saved jsonb;
begin
 perform app_phase1.require_operations();
 select * into t from public.trips where id=p_trip for update;
 if not app_pretrip.enabled(p_trip) or not public.app_trip_writable(p_trip) then raise exception 'PRETRIP_FORBIDDEN' using errcode='42501'; end if;
 if p_expected_version is distinct from t.version then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 mid:=public.app_current_member_id(); cid:=(p_data->>'candidateId')::uuid; pid:=(p_data->>'planId')::uuid;
 if cid is not null and not exists(select 1 from public.trip_bucket_list where trip_id=p_trip and id=cid and deleted_at is null) then raise exception 'CANDIDATE_NOT_FOUND' using errcode='42501'; end if;
 if pid is not null and not exists(select 1 from public.trip_plans where trip_id=p_trip and id=pid) then raise exception 'PLAN_NOT_FOUND' using errcode='42501'; end if;
 if p_action='candidate' then
  if exists(select 1 from jsonb_each_text(p_data) x where x.key in ('sourceUrl','privateSourceUrl') and coalesce(x.value,'')<>'' and x.value !~ '^https?://') then raise exception 'INVALID_SOURCE_URL'; end if;
  if not app_pretrip.candidate_allowed(p_trip,p_data->>'category') or length(btrim(coalesce(p_data->>'title','')))=0 then raise exception 'INVALID_CANDIDATE'; end if;
  if (p_data->>'price')::numeric<0 or abs((p_data->>'lat')::numeric)>90 or abs((p_data->>'lng')::numeric)>180 then raise exception 'INVALID_CANDIDATE'; end if;
  insert into public.trip_bucket_list(trip_id,category,title,price,address,lat,lng,place_id,link,intent)
  values(p_trip,p_data->>'category',btrim(p_data->>'title'),(p_data->>'price')::numeric,p_data->>'address',(p_data->>'lat')::double precision,(p_data->>'lng')::double precision,p_data->>'placeId',p_data->>'sourceUrl',coalesce(p_data->>'intent','discuss')) returning id into result;
  insert into public.candidate_private_notes(trip_id,candidate_id,member_id,note,source_url) values(p_trip,result,mid,p_data->>'privateNote',p_data->>'privateSourceUrl');
 elsif p_action='private_note' and cid is not null then
  insert into public.candidate_private_notes values(p_trip,cid,mid,p_data->>'privateNote',p_data->>'privateSourceUrl') on conflict(candidate_id,member_id) do update set note=excluded.note,source_url=excluded.source_url;
 elsif p_action='vote' and cid is not null then
  if p_data->>'preference' is null then delete from public.candidate_votes where candidate_id=cid and member_id=mid;
  else insert into public.candidate_votes values(p_trip,cid,mid,(p_data->>'preference')::smallint) on conflict(candidate_id,member_id) do update set preference=excluded.preference; end if;
 elsif p_action='create_plan' then
  if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
  insert into public.trip_plans(trip_id,name) values(p_trip,p_data->>'name') returning id into result;
  if t.active_plan_id is null then
   -- Adopt original activities once. Shared booking records are never copied.
   update public.trip_itinerary set plan_id=result where trip_id=p_trip and item_type='activity' and plan_id is null and deleted_at is null;
   update public.trips set active_plan_id=result where id=p_trip;
  end if;
 elsif p_action='place' and cid is not null then
  -- Flag-off clients target the current formal plan. First placement creates it
  -- and adopts unplanned activities atomically, under this same lock and CAS.
  pid:=coalesce(pid,t.active_plan_id);
  if pid is null then
   insert into public.trip_plans(trip_id,name) values(p_trip,'正式方案') returning id into pid;
   update public.trip_itinerary set plan_id=pid where trip_id=p_trip and item_type='activity' and plan_id is null and deleted_at is null;
   update public.trips set active_plan_id=pid where id=p_trip;
  end if;
  select * into c from public.trip_bucket_list where id=cid and trip_id=p_trip;
  if (p_data->>'day')::integer<0 or (p_data->>'day')::integer>coalesce(t.end_date-t.start_date+1,1) then raise exception 'DAY_OUT_OF_RANGE'; end if;
  insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,start_time,location,item_type,transport_type,note,map_url,lat,lng,place_id)
  values(p_trip,pid,cid,(p_data->>'day')::integer,nullif(p_data->>'time','')::time,c.title,'activity',t.default_transport,c.note,c.link,c.lat,c.lng,c.place_id) returning id into result;
 elsif p_action='unplace' then
  if not exists(select 1 from public.trip_itinerary where trip_id=p_trip and id=(p_data->>'itemId')::uuid and candidate_id is not null and deleted_at is null) then raise exception 'PLACEMENT_NOT_FOUND'; end if;
  result:=(public.app_recycle_write('itinerary',(p_data->>'itemId')::uuid,'delete',t.version)->>'id')::uuid;
  if result is null then raise exception 'PLACEMENT_NOT_FOUND'; end if;
 elsif p_action='create_list' then
  insert into public.candidate_lists(trip_id,name) values(p_trip,p_data->>'name') returning id into result;
 elsif p_action in ('list_add','list_remove') and cid is not null then
  lid:=(p_data->>'listId')::uuid;
  if not exists(select 1 from public.candidate_lists where trip_id=p_trip and id=lid) then raise exception 'LIST_NOT_FOUND'; end if;
  if p_action='list_add' then insert into public.candidate_list_items values(p_trip,lid,cid) on conflict do nothing;
  else delete from public.candidate_list_items where trip_id=p_trip and list_id=lid and candidate_id=cid; end if;
 elsif p_action='apply' and pid is not null then
  if public.app_trip_role(p_trip)<>'organizer' then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
  if t.active_plan_id is distinct from pid then
   select coalesce(jsonb_agg(to_jsonb(i) order by i.day,i.start_time,i.id),'[]') into saved from public.trip_itinerary i where trip_id=p_trip and plan_id=t.active_plan_id and deleted_at is null;
   insert into public.trip_plan_snapshots(trip_id,plan_id,version,items) values(p_trip,t.active_plan_id,t.version,saved);
   update public.trips set active_plan_id=pid where id=p_trip;
  end if;
 else raise exception 'UNSUPPORTED_PRETRIP_ACTION'; end if;
 -- Every command consumes one CAS version, even vote/withdraw/list changes.
 if p_action not in ('apply','create_plan') or (p_action='create_plan' and t.active_plan_id is not null) or (p_action='apply' and t.active_plan_id=pid) then update public.trips set name=name where id=p_trip; end if;
 perform app_phase1.audit('pretrip.'||p_action,'trip',p_trip);
 return jsonb_build_object('id',result,'version',(select version from public.trips where id=p_trip));
end $$;

create or replace function public.app_trip_shared_content(p_trip uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.app_can_read_trip(t.id) and (public.app_trip_role(t.id) in ('organizer','participant') or t.visibility='group_shared') then jsonb_build_object(
 'itinerary',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'day',i.day,'startTime',i.start_time,'endTime',i.end_time,'location',i.location,'lat',i.lat,'lng',i.lng)) from public.trip_itinerary i where i.deleted_at is null and i.trip_id=t.id and i.phase1_shared and i.item_type='activity' and ((to_jsonb(i)->>'plan_id') is null or to_jsonb(i)->>'plan_id'=to_jsonb(t)->>'active_plan_id')),'[]'),
 'places',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,'lat',b.lat,'lng',b.lng)) from public.trip_bucket_list b where b.deleted_at is null and b.trip_id=t.id and b.phase1_shared and b.category='attraction'),'[]'),
 'album',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'day',p.day)) from public.trip_photos p where p.trip_id=t.id and p.phase1_shared),'[]'))
 else null end from public.trips t where t.id=p_trip and public.app_can_read_trip(t.id)
$$;

create or replace function public.travel_wallet_read(item uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.wallet_items w where w.deleted_at is null and w.id=item and public.travel_can_read_private(w.trip_id)
 and (w.created_by=public.app_current_member_id() or exists(select 1 from public.wallet_item_holders h
 where h.wallet_item_id=w.id and h.member_id=public.app_current_member_id())))
$$;

create or replace function public.travel_ref_trip(kind text, ref uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select refs.trip_id from (select trip_id from public.flight_segments where kind='flight_segment' and id=ref
 union all select trip_id from public.lodging_stays where kind='lodging_stay' and id=ref
 union all select trip_id from public.transport_segments where kind='transport_segment' and id=ref
 union all select trip_id from public.wallet_items where deleted_at is null and kind='wallet_item' and id=ref) refs
 where public.travel_can_read(refs.trip_id)
$$;

create or replace view public.travel_preparation_status with (security_barrier=true) as
 select w.trip_id,h.member_id,w.category,w.reservation_status,w.payment_status,w.ticket_status
 from public.wallet_items w join public.wallet_item_holders h on h.wallet_item_id=w.id
 join public.trips t on t.id=w.trip_id
 where w.deleted_at is null and public.travel_can_read_private(w.trip_id) and to_jsonb(t)->>'organizer_member_id'=public.app_current_member_id()::text;

create or replace function app_recycle.reference_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb:=to_jsonb(new); prev jsonb:=case when tg_op='UPDATE' then to_jsonb(old) else '{}' end; begin
 -- Only a new link is checked: correcting a visit must still work after its activity was deleted.
 if tg_op='UPDATE' and r->>'candidate_id' is not distinct from prev->>'candidate_id' and r->>'itinerary_id' is not distinct from prev->>'itinerary_id'
  and r->>'wallet_item_id' is not distinct from prev->>'wallet_item_id' then return new; end if;
 if r->>'candidate_id' is not null and exists(select 1 from public.trip_bucket_list where id=(r->>'candidate_id')::uuid and deleted_at is not null) then raise exception 'RECYCLE_PARENT_DELETED'; end if;
 if r->>'itinerary_id' is not null and exists(select 1 from public.trip_itinerary where id=(r->>'itinerary_id')::uuid and deleted_at is not null) then raise exception 'RECYCLE_PARENT_DELETED'; end if;
 if r->>'wallet_item_id' is not null and exists(select 1 from public.wallet_items where id=(r->>'wallet_item_id')::uuid and deleted_at is not null) then raise exception 'RECYCLE_PARENT_DELETED'; end if;
 return new;
end $$;
revoke all on function app_recycle.reference_guard() from public,anon,authenticated;
do $$ declare tab text; begin
 foreach tab in array array['trip_itinerary','candidate_votes','candidate_private_notes','candidate_list_items','actual_visits','activity_participation','trip_member_ticket_status','wallet_item_holders'] loop
 execute format('drop trigger if exists recycle_reference on public.%I',tab);
 execute format('create trigger recycle_reference before insert or update on public.%I for each row execute function app_recycle.reference_guard()',tab);
 end loop;
end $$;
-- Import undo really deletes its own unused candidate. A placement of it that is already in the
-- recycle bin would block that through the foreign key: detach it, keeping it restorable by itself.
create or replace function app_recycle.detach_deleted_placements() returns trigger language plpgsql security definer set search_path='' as $$
declare item uuid; begin
 for item in select id from public.trip_itinerary where trip_id=old.trip_id and candidate_id=old.id and deleted_at is not null for update loop
  insert into app_recycle.capabilities values(txid_current(),'trip_itinerary',item);
  update public.trip_itinerary set candidate_id=null where id=item;
  delete from app_recycle.capabilities where tx=txid_current() and tab='trip_itinerary' and target=item;
 end loop;
 return old;
end $$;
revoke all on function app_recycle.detach_deleted_placements() from public,anon,authenticated;
drop trigger if exists recycle_detach on public.trip_bucket_list;
create trigger recycle_detach before delete on public.trip_bucket_list for each row execute function app_recycle.detach_deleted_placements();
-- Child reads must also exclude the deleted parent (including private notes/sources).
do $$ declare tab text; begin
 foreach tab in array array['candidate_votes','candidate_private_notes','candidate_list_items'] loop
 execute format('drop policy if exists recycle_parent_visible on public.%I',tab);
 execute format('create policy recycle_parent_visible on public.%I as restrictive for select to authenticated using(candidate_id is null or exists(select 1 from public.trip_bucket_list c where c.id=candidate_id and c.deleted_at is null))',tab);
 end loop;
end $$;
-- Explicitly undo default privileges after every CREATE OR REPLACE as well.
revoke all on function public.app_pretrip_write(uuid,text,jsonb,integer), public.app_formal_itinerary(uuid), public.app_formal_itineraries(uuid[]), public.app_pretrip_items(uuid), public.app_update_formal_transport(uuid,text), public.app_trip_shared_content(uuid), public.travel_wallet_read(uuid), public.travel_ref_trip(text,uuid) from public,anon,authenticated;
grant execute on function public.app_pretrip_write(uuid,text,jsonb,integer), public.app_formal_itinerary(uuid), public.app_formal_itineraries(uuid[]), public.app_pretrip_items(uuid), public.app_update_formal_transport(uuid,text), public.app_trip_shared_content(uuid), public.travel_wallet_read(uuid), public.travel_ref_trip(text,uuid) to authenticated;
-- Source visibility keeps its existing per-field sharing rule; only tombstones are hidden.
create or replace function public.app_recycle_target_visible(p_trip uuid,p_target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.app_can_edit_trip(p_trip),false) and not exists(
 select 1 from public.trip_bucket_list where trip_id=p_trip and id=p_target and deleted_at is not null
 union all select 1 from public.trip_itinerary where trip_id=p_trip and id=p_target and deleted_at is not null
 union all select 1 from public.trip_memos where trip_id=p_trip and id=p_target and deleted_at is not null
 union all select 1 from public.trip_expenses where trip_id=p_trip and id=p_target and deleted_at is not null
 union all select 1 from public.wallet_items where trip_id=p_trip and id=p_target and deleted_at is not null)
$$;
revoke all on function public.app_recycle_target_visible(uuid,uuid) from public,anon,authenticated;
grant execute on function public.app_recycle_target_visible(uuid,uuid) to authenticated;
drop policy if exists recycle_parent_visible on public.import_sources;
create policy recycle_parent_visible on public.import_sources as restrictive for select to authenticated using(public.app_recycle_target_visible(trip_id,target_id));
create or replace function public.app_travel_booking_members(p_kind text,p_id uuid) returns uuid[]
language plpgsql volatile security definer set search_path='' as $$
declare trip uuid; owner uuid; result uuid[];
begin
 perform app_phase1.require_operations();
 -- Discover only the parent before locking; read ownership again under that lock.
 if p_kind='flight' then select trip_id into trip from public.flight_segments where id=p_id;
 elsif p_kind='wallet' then select trip_id into trip from public.wallet_items where id=p_id and deleted_at is null;
 elsif p_kind='stay' then select trip_id into trip from public.lodging_stays where id=p_id;
 else raise exception 'TRAVEL_INVALID_KIND'; end if;
 perform 1 from public.trips where id=trip for update;
 perform app_phase1.require_operations();
 if p_kind='flight' then select trip_id,created_by into trip,owner from public.flight_segments where id=p_id;
 elsif p_kind='wallet' then select trip_id,created_by into trip,owner from public.wallet_items where id=p_id and deleted_at is null;
 elsif p_kind='stay' then select trip_id into trip from public.lodging_stays where id=p_id;
 else raise exception 'TRAVEL_INVALID_KIND'; end if;
 if not coalesce(public.travel_can_edit(trip),false) or (p_kind<>'stay' and owner is distinct from public.app_current_member_id()) then raise exception 'TRAVEL_FORBIDDEN' using errcode='42501'; end if;
 if p_kind='flight' then select array_agg(member_id) into result from public.flight_segment_passengers where segment_id=p_id;
 elsif p_kind='stay' then select array_agg(member_id) into result from public.lodging_stay_members where stay_id=p_id;
 else select array_agg(member_id) into result from public.wallet_item_holders where wallet_item_id=p_id; end if;
 return coalesce(result,'{}');
end $$;
revoke all on function public.app_travel_booking_members(text,uuid) from public,anon,authenticated;
grant execute on function public.app_travel_booking_members(text,uuid) to authenticated;
-- Qualification revocation shares the trip lock used by restore/CAS.
create or replace function app_recycle.serialize_revocation() returns trigger language plpgsql security definer set search_path='' as $$ begin
 perform 1 from public.trips where id=old.trip_id for update;
 return old;
end $$;
revoke all on function app_recycle.serialize_revocation() from public,anon,authenticated;
drop trigger if exists recycle_revocation on public.trip_participants;
create trigger recycle_revocation before delete on public.trip_participants for each row execute function app_recycle.serialize_revocation();
