-- Production copy. Source: supabase/phase2/20261226000400_pretrip.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Layer C additive DRAFT / LOCAL ONLY. Spec §3.1–3.3, §6.5; B01–B03/B08/C05.

create schema app_pretrip;
revoke all on schema app_pretrip from public,anon,authenticated;
create table public.trip_plans (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 80), unique(trip_id,id), unique(trip_id,name)
);
alter table public.trips add column active_plan_id uuid;
alter table public.trips add constraint trips_active_plan_fk foreign key(id,active_plan_id) references public.trip_plans(trip_id,id) deferrable initially deferred;
alter table public.trip_bucket_list add column intent text not null default 'discuss' check(intent in ('discuss','want','must','backup','rejected'));
alter table public.trip_bucket_list add constraint pretrip_candidate_trip_id unique(trip_id,id);
alter table public.trip_itinerary add column candidate_id uuid, add column plan_id uuid;
alter table public.trip_itinerary add constraint pretrip_candidate_fk foreign key(trip_id,candidate_id) references public.trip_bucket_list(trip_id,id);
alter table public.trip_itinerary add constraint pretrip_plan_fk foreign key(trip_id,plan_id) references public.trip_plans(trip_id,id);
create table public.candidate_private_notes (
 trip_id uuid not null, candidate_id uuid not null, member_id uuid not null references public.trip_members(id),
 note text, source_url text, primary key(candidate_id,member_id),
 foreign key(trip_id,candidate_id) references public.trip_bucket_list(trip_id,id) on delete cascade
);
create table public.candidate_votes (
 trip_id uuid not null, candidate_id uuid not null, member_id uuid not null references public.trip_members(id),
 preference smallint not null check(preference in (3,2,0,-1,-3)), primary key(candidate_id,member_id),
 foreign key(trip_id,candidate_id) references public.trip_bucket_list(trip_id,id) on delete cascade
);
create table public.candidate_lists (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 80), unique(trip_id,id), unique(trip_id,name)
);
create table public.candidate_list_items (
 trip_id uuid not null, list_id uuid not null, candidate_id uuid not null, primary key(list_id,candidate_id),
 foreign key(trip_id,list_id) references public.candidate_lists(trip_id,id) on delete cascade,
 foreign key(trip_id,candidate_id) references public.trip_bucket_list(trip_id,id) on delete cascade
);
create table public.trip_plan_snapshots (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
 plan_id uuid not null, version integer not null, items jsonb not null, created_at timestamptz not null default now(),
 foreign key(trip_id,plan_id) references public.trip_plans(trip_id,id)
);
-- Independent of UI flags. Existing legacy trips retain their original category fence.
create function app_pretrip.enabled(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_phase1.state where active)
 and not exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock')
 and public.app_trip_role(p_trip) in ('organizer','participant') and exists(select 1 from public.trips where id=p_trip and not legacy_eligible)
$$;
create function app_pretrip.candidate_allowed(p_trip uuid,p_category text) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_can_edit_trip(p_trip) and (p_category='attraction' or (app_pretrip.enabled(p_trip) and p_category in ('spot','restaurant','cafe','shopping','accommodation','entertainment','nightlife','transport','amenity','medical','other')))
$$;
-- Policies must be callable by the querying role; the private schema exposes no tables.
grant usage on schema app_pretrip to authenticated;
revoke all on function app_pretrip.enabled(uuid),app_pretrip.candidate_allowed(uuid,text) from public,anon;
grant execute on function app_pretrip.enabled(uuid),app_pretrip.candidate_allowed(uuid,text) to authenticated;
do $$ declare mode text; cmd text; expr text; begin
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['select','insert','update','delete'] loop
   execute format('drop policy phase1_%s_%s on public.trip_bucket_list',mode,cmd);
   expr:='app_pretrip.candidate_allowed(trip_id,category)';
   execute format('create policy phase1_%s_%s on public.trip_bucket_list %s for %s to authenticated %s',mode,cmd,case when mode='guard' then 'as restrictive' else '' end,cmd,
    case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
create function app_pretrip.voter_active(p_trip uuid,p_member uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_participants p join public.trip_members m on m.id=p.member_id where p.trip_id=p_trip and p.member_id=p_member and m.status='active' and m.user_id is not null)
$$;
revoke all on function app_pretrip.voter_active(uuid,uuid) from public,anon;
grant execute on function app_pretrip.voter_active(uuid,uuid) to authenticated;
-- New records are RPC-written only; no client table writes, including forged authors.
do $$ declare t text; expr text; begin
 foreach t in array array['trip_plans','candidate_votes','candidate_private_notes','candidate_lists','candidate_list_items','trip_plan_snapshots'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  expr:='app_pretrip.enabled(trip_id)';
  if t='candidate_private_notes' then expr:=expr||' and member_id=public.app_current_member_id()'; end if;
  if t='candidate_votes' then expr:=expr||' and app_pretrip.voter_active(trip_id,member_id)'; end if;
  execute format('create policy pretrip_read on public.%I for select to authenticated using (%s)',t,expr);
  execute format('create policy pretrip_guard on public.%I as restrictive for all to authenticated using (%s) with check (false)',t,expr);
 end loop;
end $$;
grant select(active_plan_id) on public.trips to authenticated;
grant select(intent) on public.trip_bucket_list to authenticated;
grant select(candidate_id,plan_id) on public.trip_itinerary to authenticated;
-- Do not grant insert/update on relation/intent columns. Existing activity editor works
-- within one plan, but cannot silently move a record to another plan/trip/candidate.
create function app_pretrip.relation_guard() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='INSERT' and new.item_type='activity' and new.plan_id is null then select active_plan_id into new.plan_id from public.trips where id=new.trip_id; end if;
 if tg_op='UPDATE' and (new.trip_id<>old.trip_id or new.plan_id is distinct from old.plan_id or new.candidate_id is distinct from old.candidate_id) and current_user='authenticated' then raise exception 'PLAN_RELATION_IMMUTABLE' using errcode='42501'; end if;
 return new;
end $$;
create trigger pretrip_relation before insert or update on public.trip_itinerary for each row execute function app_pretrip.relation_guard();
-- A stale/flag-off client may insert an unlinked activity then DELETE its candidate.
-- Refuse that destructive second step for new trips, independent of UI flags.
-- SECURITY INVOKER retains the caller identity; legacy trips keep their old flow.
create function app_pretrip.candidate_delete_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if current_user='authenticated' and exists(select 1 from public.trips where id=old.trip_id and not legacy_eligible) then
  raise exception 'CANDIDATE_DELETE_FORBIDDEN' using errcode='42501';
 end if;
 return old;
end $$;
revoke all on function app_pretrip.candidate_delete_guard() from public,anon,authenticated;
create trigger pretrip_candidate_delete before delete on public.trip_bucket_list for each row execute function app_pretrip.candidate_delete_guard();
-- All mutations serialize on the same trip row, including lifecycle/CAS switches.
create function public.app_pretrip_write(p_trip uuid,p_action text,p_data jsonb,p_expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips; mid uuid; cid uuid; pid uuid; lid uuid; result uuid; c public.trip_bucket_list; saved jsonb;
begin
 perform app_phase1.require_operations();
 select * into t from public.trips where id=p_trip for update;
 if not app_pretrip.enabled(p_trip) or not public.app_trip_writable(p_trip) then raise exception 'PRETRIP_FORBIDDEN' using errcode='42501'; end if;
 if p_expected_version is distinct from t.version then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 mid:=public.app_current_member_id(); cid:=(p_data->>'candidateId')::uuid; pid:=(p_data->>'planId')::uuid;
 if cid is not null and not exists(select 1 from public.trip_bucket_list where trip_id=p_trip and id=cid) then raise exception 'CANDIDATE_NOT_FOUND' using errcode='42501'; end if;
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
   update public.trip_itinerary set plan_id=result where trip_id=p_trip and item_type='activity' and plan_id is null;
   update public.trips set active_plan_id=result where id=p_trip;
  end if;
 elsif p_action='place' and cid is not null then
  -- Flag-off clients target the current formal plan. First placement creates it
  -- and adopts unplanned activities atomically, under this same lock and CAS.
  pid:=coalesce(pid,t.active_plan_id);
  if pid is null then
   insert into public.trip_plans(trip_id,name) values(p_trip,'正式方案') returning id into pid;
   update public.trip_itinerary set plan_id=pid where trip_id=p_trip and item_type='activity' and plan_id is null;
   update public.trips set active_plan_id=pid where id=p_trip;
  end if;
  select * into c from public.trip_bucket_list where id=cid and trip_id=p_trip;
  if (p_data->>'day')::integer<0 or (p_data->>'day')::integer>coalesce(t.end_date-t.start_date+1,1) then raise exception 'DAY_OUT_OF_RANGE'; end if;
  insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,start_time,location,item_type,transport_type,note,map_url,lat,lng,place_id)
  values(p_trip,pid,cid,(p_data->>'day')::integer,nullif(p_data->>'time','')::time,c.title,'activity',t.default_transport,c.note,c.link,c.lat,c.lng,c.place_id) returning id into result;
 elsif p_action='unplace' then
  delete from public.trip_itinerary where trip_id=p_trip and id=(p_data->>'itemId')::uuid and candidate_id is not null returning id into result;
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
   select coalesce(jsonb_agg(to_jsonb(i) order by i.day,i.start_time,i.id),'[]') into saved from public.trip_itinerary i where trip_id=p_trip and plan_id=t.active_plan_id;
   insert into public.trip_plan_snapshots(trip_id,plan_id,version,items) values(p_trip,t.active_plan_id,t.version,saved);
   update public.trips set active_plan_id=pid where id=p_trip;
  end if;
 else raise exception 'UNSUPPORTED_PRETRIP_ACTION'; end if;
 -- Every command consumes one CAS version, even vote/withdraw/list changes.
 if p_action not in ('apply','create_plan') or (p_action='create_plan' and t.active_plan_id is not null) or (p_action='apply' and t.active_plan_id=pid) then update public.trips set name=name where id=p_trip; end if;
 perform app_phase1.audit('pretrip.'||p_action,'trip',p_trip);
 return jsonb_build_object('id',result,'version',(select version from public.trips where id=p_trip));
end $$;
revoke all on function public.app_pretrip_write(uuid,text,jsonb,integer) from public,anon;
grant execute on function public.app_pretrip_write(uuid,text,jsonb,integer) to authenticated;
-- Formal view for every consumer; draft rows remain available to the plan panel.
create function public.app_formal_itinerary(p_trip uuid) returns setof public.trip_itinerary
language sql stable security invoker set search_path='' as $$
 select i.* from public.trip_itinerary i join public.trips t on t.id=i.trip_id
 where i.trip_id=p_trip and (i.plan_id is null or i.plan_id=t.active_plan_id) order by i.day,i.start_time
$$;
revoke all on function public.app_formal_itinerary(uuid) from public,anon;
grant execute on function public.app_formal_itinerary(uuid) to authenticated;
revoke all on function app_pretrip.relation_guard() from public,anon,authenticated;
-- Only active, bound participants can reply; unbound accounting names are excluded.
create function public.app_pretrip_voters(p_trip uuid) returns table(member_id uuid,nickname text)
language sql stable security definer set search_path='' as $$
 select m.id,m.nickname from public.trip_participants p join public.trip_members m on m.id=p.member_id
 where p.trip_id=p_trip and app_pretrip.enabled(p_trip) and m.status='active' and m.user_id is not null
$$;
revoke all on function public.app_pretrip_voters(uuid) from public,anon;
grant execute on function public.app_pretrip_voters(uuid) to authenticated;
-- Direct legacy editors also serialize/advance CAS, so switching never silently
-- applies against a stale candidate or activity edit.
create function app_pretrip.content_version() returns trigger language plpgsql security definer set search_path='' as $$
declare parent uuid; begin
 parent:=case when tg_op='DELETE' then old.trip_id else new.trip_id end;
 update public.trips set name=name where id=parent;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function app_pretrip.content_version() from public,anon,authenticated;
create trigger pretrip_version after insert or update or delete on public.trip_itinerary for each row execute function app_pretrip.content_version();
create trigger pretrip_version after insert or update or delete on public.trip_bucket_list for each row execute function app_pretrip.content_version();
create function public.app_formal_itineraries(p_trips uuid[]) returns setof public.trip_itinerary
language sql stable security invoker set search_path='' as $$
 select i.* from public.trip_itinerary i join public.trips t on t.id=i.trip_id
 where i.trip_id=any(p_trips) and (i.plan_id is null or i.plan_id=t.active_plan_id)
$$;
revoke all on function public.app_formal_itineraries(uuid[]) from public,anon;
grant execute on function public.app_formal_itineraries(uuid[]) to authenticated;
create function public.app_update_formal_transport(p_trip uuid,p_transport text) returns setof uuid
language sql volatile security invoker set search_path='' as $$
 update public.trip_itinerary i set transport_type=p_transport from public.trips t
 where i.trip_id=p_trip and t.id=i.trip_id and (i.plan_id is null or i.plan_id=t.active_plan_id) returning i.id
$$;
revoke all on function public.app_update_formal_transport(uuid,text) from public,anon;
grant execute on function public.app_update_formal_transport(uuid,text) to authenticated;
-- Default readers (including an older/flag-off client) see only the formal
-- itinerary. Draft access is a separately qualified, read-only RPC.
create policy pretrip_formal_select on public.trip_itinerary as restrictive for select to authenticated
 using(plan_id is null or exists(select 1 from public.trips t where t.id=trip_id and t.active_plan_id=plan_id));
create function public.app_pretrip_items(p_trip uuid) returns setof public.trip_itinerary
language sql stable security definer set search_path='' as $$
 select i.* from public.trip_itinerary i where i.trip_id=p_trip and i.item_type='activity' and app_pretrip.enabled(p_trip)
$$;
revoke all on function public.app_pretrip_items(uuid) from public,anon;
grant execute on function public.app_pretrip_items(uuid) to authenticated;
