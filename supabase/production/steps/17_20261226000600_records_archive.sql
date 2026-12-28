-- Production copy. Source: supabase/phase2/20261226000600_records_archive.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT / LOCAL TESTING ONLY. Spec §2.3, §3.3, §4.3, A10/B04/B05/K02/K03.

create schema if not exists app_record;
revoke all on schema app_record from public,anon,authenticated;
alter table public.trips drop constraint trips_lifecycle_check, drop constraint trips_manual_lifecycle_check;
alter table public.trips add constraint trips_lifecycle_check check(lifecycle in ('planning','ongoing','wrap_up','completed','archived')),
 add constraint trips_manual_lifecycle_check check(manual_lifecycle in ('planning','ongoing','wrap_up','completed','archived')),
 add column if not exists start_timezone text not null default 'Asia/Taipei', add column if not exists end_timezone text not null default 'Asia/Taipei';
grant select(start_timezone,end_timezone) on public.trips to authenticated;
create or replace function public.app_effective_lifecycle(p_trip uuid) returns text language sql stable security definer set search_path='' as $$
 select case when manual_lifecycle is not null then manual_lifecycle when lifecycle in ('completed','archived') then lifecycle
 when (now() at time zone start_timezone)::date < start_date then 'planning'
 when end_date is not null and (now() at time zone end_timezone)::date > end_date then 'wrap_up' else 'ongoing' end from public.trips where id=p_trip and public.app_can_edit_trip(p_trip)
$$;
revoke all on function public.app_effective_lifecycle(uuid) from public,anon;
grant execute on function public.app_effective_lifecycle(uuid) to authenticated;
create or replace function public.app_trip_writable(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_trip_role(p_trip) in ('organizer','participant') and public.app_effective_lifecycle(p_trip) in ('planning','ongoing','wrap_up')
$$;
create or replace function public.app_trip_content_writable(p_trip uuid,p_kind text,p_op text) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_can_edit_trip(p_trip) and (public.app_effective_lifecycle(p_trip) in ('planning','ongoing','wrap_up') or
 (public.app_effective_lifecycle(p_trip)='completed' and p_kind in ('trip_photos','trip_journals') and p_op='INSERT'))
$$;
-- Qualification additions expose historical content. Serialize with lifecycle changes,
-- including invitation acceptance by a caller who is not yet a participant.
create or replace function app_record.participant_lifecycle_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare state text; begin
 if tg_op='UPDATE' and new.trip_id=old.trip_id and new.member_id=old.member_id then return new; end if;
 perform app_phase1.require_operations();
 select coalesce(manual_lifecycle,lifecycle) into state from public.trips where id=new.trip_id for update;
 perform app_phase1.require_operations();
 if state is null or state in ('completed','archived') then raise exception 'TRIP_LIFECYCLE_LOCKED' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function app_record.participant_lifecycle_guard() from public,anon,authenticated;
drop trigger if exists record_participant_lifecycle on public.trip_participants;
create trigger record_participant_lifecycle before insert or update on public.trip_participants for each row execute function app_record.participant_lifecycle_guard();
-- Existing caller-scoped projection gains endpoint zones and the effective state.
do $$ declare body text; begin
 body=pg_get_functiondef('public.app_trip_authorization_facts(uuid)'::regprocedure);
 body=replace(body,$old$'lifecycle',t.lifecycle$old$,$new$'lifecycle',public.app_effective_lifecycle(p_trip)$new$);
 if position('startTimezone' in body)=0 then
 body=replace(body,$old$'startLocalDate',t.start_date,'endLocalDate',t.end_date,$old$,$new$'startLocalDate',t.start_date,'endLocalDate',t.end_date,'startTimezone',t.start_timezone,'endTimezone',t.end_timezone,$new$);
 end if;
 execute body;
end $$;
-- Travel used a separate state predicate. Keep a single effective lifecycle authority.
create or replace function public.travel_can_edit(trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_can_edit_trip(trip) and public.app_effective_lifecycle(trip) in ('planning','ongoing','wrap_up')
$$;
create table if not exists public.trip_lifecycle_events (
 id uuid primary key default gen_random_uuid(),trip_id uuid not null references public.trips(id),
 actor_member_id uuid not null references public.trip_members(id),from_state text not null,to_state text not null,
 reason text not null check(length(btrim(reason)) between 1 and 500),version integer not null,created_at timestamptz not null default now(),unique(trip_id,version)
);
-- Private transaction capability: never a client-settable GUC, never an exposed write grant.
create table if not exists app_record.transitions(tx bigint,trip uuid,primary key(tx,trip));
create or replace function app_record.transition_permitted(prev jsonb,nxt jsonb) returns boolean language sql set search_path='' as $$
 select (prev-array['lifecycle','manual_lifecycle','version','start_timezone','end_timezone'])=(nxt-array['lifecycle','manual_lifecycle','version','start_timezone','end_timezone']) and
 exists(select 1 from app_record.transitions where tx=txid_current() and trip=(prev->>'id')::uuid)
$$;
do $$ declare body text; begin
 body=pg_get_functiondef('app_phase1.content_lifecycle_guard()'::regprocedure);
 if position('if tg_op=''UPDATE'' and tg_table_name=''trips'' and' in body)=0 then raise exception 'LIFECYCLE_GUARD_DRIFT'; end if;
 if position('app_record.transition_permitted(prev,nextrow)' in body)>0 then return; end if;
 body=replace(body,'-- One-way privacy reductions',E'if tg_op=\'UPDATE\' and tg_table_name=\'trips\' and app_record.transition_permitted(prev,nextrow) then return new; end if;\n -- One-way privacy reductions');
 execute body;
end $$;
create or replace function public.app_transition_trip(p_trip uuid,p_action text,p_version integer,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips; state text; target text; result jsonb;
begin
 perform app_phase1.require_operations();
 select * into t from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not found or not coalesce(public.app_trip_role(p_trip) in ('organizer','participant'),false) then raise exception 'TRIP_FORBIDDEN' using errcode='42501'; end if;
 if t.version is distinct from p_version then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 state=public.app_effective_lifecycle(p_trip);
 if p_action='refresh' then
  if t.manual_lifecycle is not null or t.lifecycle=state then return jsonb_build_object('state',state,'version',t.version); end if;
  target=state; p_reason='日期自動切換';
 else
  if public.app_trip_role(p_trip)<>'organizer' then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'REASON_REQUIRED' using errcode='23514'; end if;
  target=case when p_action='complete' and state in ('planning','ongoing','wrap_up') then 'completed'
   when p_action='archive' and state='completed' then 'archived'
   when p_action='reopen' and state in ('completed','archived') then 'wrap_up' end;
  if target is null then raise exception 'INVALID_TRANSITION' using errcode='23514'; end if;
 end if;
 insert into app_record.transitions values(txid_current(),p_trip);
 update public.trips set lifecycle=target,manual_lifecycle=case when p_action='refresh' then null else target end where id=p_trip returning jsonb_build_object('state',target,'version',version) into result;
 delete from app_record.transitions where tx=txid_current() and trip=p_trip;
 insert into public.trip_lifecycle_events(trip_id,actor_member_id,from_state,to_state,reason,version) values(p_trip,public.app_current_member_id(),case when p_action='refresh' then t.lifecycle else state end,target,btrim(p_reason),(result->>'version')::int);
 perform app_phase1.audit('trip.'||p_action,'trip',p_trip);
 return result;
end $$;
-- Organizer configures endpoint IANA zones without a client column write grant.
create or replace function public.app_set_trip_timezones(p_trip uuid,p_version integer,p_start text,p_end text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_trip_role(p_trip)='organizer' and public.app_trip_writable(p_trip),false) then raise exception 'TRIP_FORBIDDEN' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 1 and 500 or not exists(select 1 from pg_timezone_names where name=p_start) or not exists(select 1 from pg_timezone_names where name=p_end) then raise exception 'INVALID_TIMEZONE_OR_REASON' using errcode='23514'; end if;
 insert into app_record.transitions values(txid_current(),p_trip);
 update public.trips set start_timezone=p_start,end_timezone=p_end where id=p_trip and version=p_version;
 if not found then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 delete from app_record.transitions where tx=txid_current() and trip=p_trip;
 perform app_phase1.audit('trip.timezones_changed','trip',p_trip);
end $$;
create table if not exists public.activity_participation (
 trip_id uuid not null references public.trips(id), itinerary_id uuid not null references public.trip_itinerary(id),
 member_id uuid not null references public.trip_members(id),subgroup text not null default '全員' check(length(btrim(subgroup)) between 1 and 60),
 skipped boolean not null default false,primary key(itinerary_id,member_id)
);
-- Participation overrides belong to the placement; personal visit snapshots do not.
alter table public.activity_participation drop constraint if exists activity_participation_itinerary_id_fkey;
alter table public.activity_participation add constraint activity_participation_itinerary_id_fkey foreign key(itinerary_id) references public.trip_itinerary(id) on delete cascade;
create table if not exists public.actual_visits (
 id uuid primary key default gen_random_uuid(),trip_id uuid not null references public.trips(id),member_id uuid not null references public.trip_members(id),
 source_key text not null, itinerary_id uuid references public.trip_itinerary(id) on delete set null,
 visit_date date not null,place_key text not null,location text not null check(length(btrim(location)) between 1 and 200),
 lat double precision check(lat between -90 and 90),lng double precision check(lng between -180 and 180),
 private_rating integer check(private_rating between 1 and 5),corrected boolean not null default false,
 unique(trip_id,member_id,source_key)
);
create or replace function public.app_set_activity_participation(p_trip uuid,p_item uuid,p_skipped boolean,p_group text) returns void language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'TRIP_LIFECYCLE_LOCKED' using errcode='42501'; end if;
 if not exists(select 1 from public.app_formal_itineraries(array[p_trip]) where id=p_item and trip_id=p_trip and item_type='activity') then raise exception 'INVALID_ITEM' using errcode='23514'; end if;
 insert into public.activity_participation values(p_trip,p_item,public.app_current_member_id(),btrim(p_group),p_skipped)
 on conflict(itinerary_id,member_id) do update set subgroup=excluded.subgroup,skipped=excluded.skipped;
end $$;
-- Caller confirms their own participation. Every participant confirms independently; no organizer forging visits.
create or replace function public.app_confirm_day(p_trip uuid,p_day integer,p_date date) returns integer language plpgsql security definer set search_path='' as $$
declare n integer; begin
 perform app_phase1.require_operations();
 perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'TRIP_LIFECYCLE_LOCKED' using errcode='42501'; end if;
 if p_date is null or p_day is null then raise exception 'DATE_REQUIRED' using errcode='23514'; end if;
 -- Explicitly skipped auto records may be corrected by reconfirming; never delete personal corrections.
 delete from public.actual_visits v using public.activity_participation a,public.app_formal_itineraries(array[p_trip]) i
 where v.trip_id=p_trip and v.member_id=public.app_current_member_id() and not v.corrected
 and v.itinerary_id=i.id and i.day=p_day and a.itinerary_id=i.id and a.member_id=v.member_id and a.skipped;
 insert into public.actual_visits(trip_id,member_id,source_key,itinerary_id,visit_date,place_key,location,lat,lng)
 select p_trip,public.app_current_member_id(),'item:'||i.id,i.id,p_date,
 'location:'||lower(btrim(i.location)),i.location,i.lat,i.lng from public.app_formal_itineraries(array[p_trip]) i
 where i.trip_id=p_trip and i.day=p_day and i.item_type='activity' and not exists(
 select 1 from public.activity_participation a where a.itinerary_id=i.id and a.member_id=public.app_current_member_id() and a.skipped)
 on conflict(trip_id,member_id,source_key) do nothing;
 get diagnostics n=row_count; return n;
end $$;
-- Stable client key for an ad-hoc stop; edits require the same key and retain personal corrections on daily retry.
drop function if exists public.app_save_visit(uuid,uuid,date,text,double precision,double precision,integer);
create or replace function public.app_save_visit(p_trip uuid,p_key uuid,p_date date,p_location text,p_lat double precision default null,p_lng double precision default null,p_rating integer default null,p_clear_coordinates boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare v uuid; begin
 perform app_phase1.require_operations(); perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'TRIP_LIFECYCLE_LOCKED' using errcode='42501'; end if;
 insert into public.actual_visits(id,trip_id,member_id,source_key,visit_date,place_key,location,lat,lng,private_rating,corrected)
 values(p_key,p_trip,public.app_current_member_id(),'adhoc:'||p_key,p_date,'location:'||lower(btrim(p_location)),btrim(p_location),case when p_clear_coordinates then null else p_lat end,case when p_clear_coordinates then null else p_lng end,p_rating,true)
 on conflict(id) do update set visit_date=excluded.visit_date,place_key=excluded.place_key,location=excluded.location,lat=case when p_clear_coordinates then null else coalesce(p_lat,actual_visits.lat) end,lng=case when p_clear_coordinates then null else coalesce(p_lng,actual_visits.lng) end,private_rating=excluded.private_rating,corrected=true
 where actual_visits.trip_id=p_trip and actual_visits.member_id=public.app_current_member_id() returning id into v;
 if v is null then raise exception 'VISIT_FORBIDDEN' using errcode='42501'; end if;
 return v;
end $$;
-- Atomic, idempotent same-currency transfers; cross-currency repayment remains disabled (§4.2).
alter table public.trip_expenses add column if not exists settlement_key uuid;
create unique index if not exists trip_settlement_key on public.trip_expenses(settlement_key) where settlement_key is not null;
create or replace function public.app_settle_transfer(p_key uuid,p_trip uuid,p_to uuid,p_amount bigint,p_currency text) returns uuid language plpgsql security definer set search_path='' as $$
declare old public.trip_expenses; v uuid; actor uuid:=public.app_current_member_id(); begin
 perform app_phase1.require_operations(); perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'TRIP_LIFECYCLE_LOCKED' using errcode='42501'; end if;
 if p_key is null or p_amount is null or p_amount<=0 or p_amount>9007199254740991 or p_currency is null or p_currency not in ('KRW','TWD','JPY','USD','EUR') or p_to is null or p_to=actor or not exists(select 1 from public.trip_participants where trip_id=p_trip and member_id=p_to) then raise exception 'INVALID_TRANSFER' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into old from public.trip_expenses where settlement_key=p_key;
 if found then
  if old.trip_id<>p_trip or old.created_by<>actor or old.participants<>array[p_to::text] or old.amount_minor<>p_amount or old.currency<>p_currency then raise exception 'TRANSFER_RETRY_MISMATCH' using errcode='23514'; end if;
  return old.id;
 end if;
 insert into public.trip_expenses(trip_id,item_name,amount,amount_minor,currency,payer,participants,split_type,is_transfer,created_by,settlement_key)
 values(p_trip,'✔️ 結清款項',p_amount::numeric / case when p_currency in ('KRW','JPY') then 1 else 100 end,p_amount,p_currency,actor::text,array[p_to::text],'equal',true,actor,p_key) returning id into v;
 perform app_phase1.audit('settlement.created','expense',v); return v;
end $$;
create or replace function public.app_records_readable(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_phase1.state where active) and not exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock') and public.app_trip_role(p_trip) in ('organizer','participant')
$$;
revoke all on function public.app_records_readable(uuid) from public,anon;
grant execute on function public.app_records_readable(uuid) to authenticated;
-- New tables are RPC-write-only and subject to current qualification + lifecycle even through definer paths.
do $$ declare t text; begin
 foreach t in array array['trip_lifecycle_events','activity_participation','actual_visits'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('drop policy if exists record_guard on public.%I',t);
  execute format('create policy record_guard on public.%I as restrictive for all to authenticated using(public.app_records_readable(trip_id) %s) with check(false)',t,case when t='actual_visits' then 'and member_id=public.app_current_member_id()' else '' end);
  execute format('drop policy if exists record_read on public.%I',t);
  execute format('create policy record_read on public.%I for select to authenticated using(public.app_records_readable(trip_id) %s)',t,case when t='actual_visits' then 'and member_id=public.app_current_member_id()' else '' end);
  if t<>'trip_lifecycle_events' then execute format('drop trigger if exists record_lifecycle on public.%I',t); execute format('create trigger record_lifecycle before insert or update or delete on public.%I for each row execute function app_phase1.content_lifecycle_guard()',t); end if;
 end loop;
end $$;
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('app_set_trip_timezones','app_transition_trip','app_set_activity_participation','app_confirm_day','app_save_visit','app_settle_transfer') loop
 execute format('revoke all on function %s from public,anon',f.signature);execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
end $$;
