-- Production copy. Source: supabase/phase2/20261226000500_travel_money.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT / LOCAL ONLY. Spec B08–B11/B13, §4.2–5.4. Never apply to production here.

create table if not exists public.travel_timeline_refs (
 trip_id uuid not null references public.trips(id), ref_type text not null check(ref_type in ('flight_segment','lodging_stay')),
 ref_id uuid not null, primary key(trip_id,ref_type,ref_id)
);
alter table public.travel_timeline_refs enable row level security;
drop policy if exists travel_read on public.travel_timeline_refs;
create policy travel_read on public.travel_timeline_refs for select to authenticated using (
 public.travel_can_read_private(trip_id) and
 case when ref_type='flight_segment' then public.travel_flight_read(ref_id)
 else public.travel_ref_trip(ref_type,ref_id)=trip_id end);
revoke all on public.travel_timeline_refs from public,anon,authenticated;
grant select on public.travel_timeline_refs to authenticated;
-- Backfill references only, never duplicate an order or change its times.
insert into public.travel_timeline_refs select trip_id,'flight_segment',id from public.flight_segments
 union all select trip_id,'lodging_stay',id from public.lodging_stays on conflict do nothing;

-- JSON keys are allowlisted; caller cannot set ownership, parent, version or generated fields.
-- One transaction covers CAS, main row, replacement member set and fixed reference.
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
create or replace function public.app_travel_booking_members(p_kind text,p_id uuid) returns uuid[]
language plpgsql volatile security definer set search_path='' as $$
declare trip uuid; owner uuid; result uuid[];
begin
 perform app_phase1.require_operations();
 -- Discover only the parent before locking; read ownership again under that lock.
 if p_kind='flight' then select trip_id into trip from public.flight_segments where id=p_id;
 elsif p_kind='wallet' then select trip_id into trip from public.wallet_items where id=p_id;
 elsif p_kind='stay' then select trip_id into trip from public.lodging_stays where id=p_id;
 else raise exception 'TRAVEL_INVALID_KIND'; end if;
 perform 1 from public.trips where id=trip for update;
 perform app_phase1.require_operations();
 if p_kind='flight' then select trip_id,created_by into trip,owner from public.flight_segments where id=p_id;
 elsif p_kind='wallet' then select trip_id,created_by into trip,owner from public.wallet_items where id=p_id;
 elsif p_kind='stay' then select trip_id into trip from public.lodging_stays where id=p_id;
 else raise exception 'TRAVEL_INVALID_KIND'; end if;
 if not coalesce(public.travel_can_edit(trip),false) or (p_kind<>'stay' and owner is distinct from public.app_current_member_id()) then raise exception 'TRAVEL_FORBIDDEN' using errcode='42501'; end if;
 if p_kind='flight' then select array_agg(member_id) into result from public.flight_segment_passengers where segment_id=p_id;
 elsif p_kind='stay' then select array_agg(member_id) into result from public.lodging_stay_members where stay_id=p_id;
 else select array_agg(member_id) into result from public.wallet_item_holders where wallet_item_id=p_id; end if;
 return coalesce(result,'{}');
end $$;

create table if not exists public.booking_payment_events (
 id uuid primary key, trip_id uuid not null references public.trips(id),
 ref_type text not null check(ref_type in ('flight_segment','lodging_stay','transport_segment','wallet_item')),ref_id uuid not null,
 created_by uuid not null references public.trip_members(id), phase text not null check(phase in ('deposit','balance')),
 amount_minor bigint not null check(amount_minor between 0 and 9007199254740991), currency text not null check(currency in ('KRW','TWD')),
 total_minor bigint not null check(total_minor>=amount_minor and total_minor<=9007199254740991),
 decision text not null default 'later' check(decision in ('later','accept','reject')),
 payer_member_id uuid not null references public.trip_members(id), participant_ids uuid[] not null,
 fx_base_currency text check(fx_base_currency ~ '^[A-Z]{3}$'),
 fx_rate_to_base numeric(18,8) check(fx_rate_to_base>0 and fx_rate_to_base<>'NaN'::numeric), fx_recorded_at timestamptz,
 created_at timestamptz not null default now(), check((fx_rate_to_base is null)=(fx_recorded_at is null)),check((fx_rate_to_base is null)=(fx_base_currency is null)),check(cardinality(participant_ids)>0)
);
alter table public.booking_payment_events enable row level security;
drop policy if exists payment_read on public.booking_payment_events;
create policy payment_read on public.booking_payment_events for select to authenticated using(public.travel_can_read_private(trip_id));
revoke all on public.booking_payment_events from public,anon,authenticated;
grant select on public.booking_payment_events to authenticated;
alter table public.trip_expenses add column if not exists payment_event_id uuid unique references public.booking_payment_events(id);
-- Preserve the unique link even if someone attempts to detach or erase an accepted payment.
create or replace function public.travel_payment_expense_guard() returns trigger language plpgsql set search_path='' as $$ begin
 if old.payment_event_id is not null and (tg_op='DELETE' or new.payment_event_id is distinct from old.payment_event_id) then
 raise exception 'PAYMENT_EXPENSE_LINK_LOCKED' using errcode='42501'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
drop trigger if exists travel_payment_expense on public.trip_expenses;
create trigger travel_payment_expense before update or delete on public.trip_expenses for each row execute function public.travel_payment_expense_guard();
create or replace function public.app_record_booking_payment(p_event uuid,p_trip uuid,p_ref_type text,p_ref_id uuid,p_phase text,p_amount bigint,p_currency text,p_total bigint,p_payer uuid,p_participants uuid[],p_fx numeric default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare m uuid; old public.booking_payment_events;
begin
 perform app_phase1.require_operations();
 perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.travel_can_edit(p_trip),false) or public.travel_ref_trip(p_ref_type,p_ref_id) is distinct from p_trip
 or (p_ref_type='flight_segment' and not public.travel_flight_read(p_ref_id))
 or (p_ref_type='wallet_item' and not public.travel_wallet_read(p_ref_id)) then raise exception 'PAYMENT_FORBIDDEN' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text,0));
 -- Stable event key permits safe network retries; changed payload requires a new explicit event.
 select * into old from public.booking_payment_events where id=p_event for update;
 if found then
  if old.created_by<>public.app_current_member_id() or old.trip_id<>p_trip or old.ref_type<>p_ref_type or old.ref_id<>p_ref_id
   or old.phase<>p_phase or old.amount_minor<>p_amount or old.currency<>p_currency or old.total_minor<>p_total
   or old.payer_member_id<>p_payer or old.participant_ids<>p_participants or old.fx_rate_to_base is distinct from p_fx then
   raise exception 'PAYMENT_RETRY_MISMATCH' using errcode='23514'; end if;
  return old.id;
 end if;
 foreach m in array array_append(p_participants,p_payer) loop
  if not exists(select 1 from public.trip_participants where trip_id=p_trip and member_id=m) then raise exception 'PAYMENT_INVALID_MEMBER' using errcode='23514'; end if;
 end loop;
 if cardinality(p_participants)<>(select count(distinct x) from unnest(p_participants) x) then raise exception 'PAYMENT_DUPLICATE_MEMBER' using errcode='23514'; end if;
 insert into public.booking_payment_events(id,trip_id,ref_type,ref_id,created_by,phase,amount_minor,currency,total_minor,payer_member_id,participant_ids,fx_rate_to_base,fx_recorded_at,fx_base_currency)
 values(p_event,p_trip,p_ref_type,p_ref_id,public.app_current_member_id(),p_phase,p_amount,p_currency,p_total,p_payer,p_participants,p_fx,case when p_fx is not null then now() end,case when p_fx is not null then (select base_currency from public.trips where id=p_trip) end);
 return p_event;
end $$;
create or replace function public.app_decide_booking_payment(p_event uuid,p_decision text) returns uuid
language plpgsql security definer set search_path='' as $$
declare e public.booking_payment_events; expense uuid; trip uuid;
begin
 perform app_phase1.require_operations();
 select trip_id into trip from public.booking_payment_events where id=p_event;
 perform 1 from public.trips where id=trip for update;
 perform app_phase1.require_operations();
 select * into e from public.booking_payment_events where id=p_event for update;
 if not found or e.created_by is distinct from public.app_current_member_id() or not coalesce(public.travel_can_edit(e.trip_id),false) then raise exception 'PAYMENT_FORBIDDEN' using errcode='42501'; end if;
 if p_decision not in ('accept','later','reject') or p_decision is null then raise exception 'PAYMENT_INVALID_DECISION' using errcode='23514'; end if;
 if p_decision='accept' then
  if e.fx_rate_to_base is not null and e.fx_base_currency is distinct from (select base_currency from public.trips where id=e.trip_id) then
   raise exception 'PAYMENT_FX_BASE_MISMATCH' using errcode='23514'; end if;
 end if;
 select id into expense from public.trip_expenses where payment_event_id=p_event;
 if expense is not null then
  if p_decision<>'accept' then raise exception 'PAYMENT_ALREADY_ACCOUNTED' using errcode='23514'; end if;
  return expense;
 end if;
 if p_decision='accept' then
  insert into public.trip_expenses(trip_id,item_name,amount,payer,participants,currency,amount_minor,kind,category,created_by,payment_event_id,fx_rate_to_base,fx_source,fx_recorded_at)
  values(e.trip_id,case e.phase when 'deposit' then '訂單訂金' else '訂單尾款' end,
   case when e.currency='KRW' then e.amount_minor else e.amount_minor/100.0 end,e.payer_member_id::text,e.participant_ids::text[],e.currency,e.amount_minor,'actual','other',e.created_by,e.id,e.fx_rate_to_base,case when e.fx_rate_to_base is null then 'none' else 'manual' end,e.fx_recorded_at)
  returning id into expense;
 end if;
 update public.booking_payment_events set decision=p_decision where id=p_event;
 return expense;
end $$;
-- Pending/rejected payments are historical FX evidence too (spec §4.2).
create or replace function public.currency_guard_base() returns trigger language plpgsql set search_path='' as $$
begin
 if new.base_currency is distinct from old.base_currency and
  (exists(select 1 from public.trip_fx_rates where trip_id=old.id) or
   exists(select 1 from public.trip_expenses where trip_id=old.id and fx_rate_to_base is not null) or
   exists(select 1 from public.booking_payment_events where trip_id=old.id and fx_rate_to_base is not null)) then
  raise exception 'CURRENCY_BASE_LOCKED: reconcile existing rates and snapshots first';
 end if;
 return new;
end $$;
-- Shared trigger also protects future direct grants and definer paths.
drop trigger if exists phase1_lifecycle on public.booking_payment_events;
create trigger phase1_lifecycle before insert or update or delete on public.booking_payment_events
 for each row execute function app_phase1.content_lifecycle_guard();
drop trigger if exists phase1_lifecycle on public.travel_timeline_refs;
create trigger phase1_lifecycle before insert or update or delete on public.travel_timeline_refs
 for each row execute function app_phase1.content_lifecycle_guard();
revoke all on function public.app_save_travel_booking(text,uuid,int,jsonb,uuid[]) from public,anon,authenticated;
grant execute on function public.app_save_travel_booking(text,uuid,int,jsonb,uuid[]) to authenticated;
revoke all on function public.app_travel_booking_members(text,uuid) from public,anon,authenticated;
grant execute on function public.app_travel_booking_members(text,uuid) to authenticated;
revoke all on function public.app_record_booking_payment(uuid,uuid,text,uuid,text,bigint,text,bigint,uuid,uuid[],numeric) from public,anon,authenticated;
grant execute on function public.app_record_booking_payment(uuid,uuid,text,uuid,text,bigint,text,bigint,uuid,uuid[],numeric) to authenticated;
revoke all on function public.app_decide_booking_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.app_decide_booking_payment(uuid,text) to authenticated;
revoke all on function public.travel_payment_expense_guard() from public,anon,authenticated;
