-- Production copy. Source: supabase/phase4/20261226000400_detailed_transport.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- B12: ordered detail belongs to the existing transport record. No private ticket data.

-- New trips have no implicit transport preference. Existing explicit values are retained.
alter table public.trips alter column default_transport drop default;
alter table public.transport_segments add column if not exists detailed boolean not null default false;
alter table public.transport_segments add column if not exists legs jsonb not null default '[]';
alter table public.transport_segments add column if not exists minutes integer check(minutes between 0 and 100000);
create schema if not exists app_transport;
revoke all on schema app_transport from public,anon,authenticated;
create or replace function app_transport.validate(p_detailed boolean,p_legs jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare l jsonb; k text; v jsonb;
begin
 if p_detailed is null or jsonb_typeof(p_legs) is distinct from 'array' then return false;end if;
 if not p_detailed then return p_legs='[]';end if;
 if jsonb_array_length(p_legs) not between 1 and 50 then return false;end if;
 for l in select value from jsonb_array_elements(p_legs) loop
 if jsonb_typeof(l) is distinct from 'object' or not(l ? 'minutes') or not coalesce(l->>'mode'=any(array['walk','metro','bus','taxi','ride_hail','car','motorcycle','bicycle','airport_express','train','high_speed_rail','coach','ferry','charter','rental','unknown','wait','transfer']),false)
 or not coalesce(l->>'timing'=any(array['estimate','timetable','unknown']),false) then return false;end if;
 for k,v in select * from jsonb_each(l) loop
 if k='minutes' then
 if v<>'null' and (jsonb_typeof(v)<>'number' or v::text !~ '^[0-9]+$' or v::numeric>100000) then return false;end if;
 elsif not(k=any(array['mode','timing','operator','route','service','from','to','platform','exit','verifiedOn'])) or jsonb_typeof(v)<>'string' or length(v#>>'{}')>500 then return false;
 end if;
 end loop;
 if l ? 'verifiedOn' and ((l->>'verifiedOn') !~ '^\d{4}-\d{2}-\d{2}$' or (l->>'verifiedOn')::date::text<>l->>'verifiedOn' or l->>'timing'='unknown') then return false;end if;
 end loop;
 return true;
exception when others then return false;
end $$;
-- Constraint is invoked by the table owner via the definer RPC; clients cannot write new columns.
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.transport_segments'::regclass and conname='transport_detail_valid') then
 alter table public.transport_segments add constraint transport_detail_valid check(app_transport.validate(detailed,legs));end if;
end $$;
create or replace function public.app_save_transport(p_trip uuid,p_id uuid,p_version integer,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old public.transport_segments; n public.transport_segments; result public.transport_segments;
begin
 perform 1 from public.trips where id=p_trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_is_active_member(),false) or not coalesce(public.app_trip_role(p_trip) in ('organizer','participant'),false)
 or not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'TRANSPORT_FORBIDDEN' using errcode='42501';end if;
 if p_id is not null then
 select * into old from public.transport_segments where id=p_id and trip_id=p_trip for update;
 if not found then raise exception 'TRANSPORT_FORBIDDEN' using errcode='42501';end if;
 if p_version is distinct from old.version then raise exception 'TRANSPORT_VERSION_CONFLICT' using errcode='40001';end if;
 elsif p_version is not null then raise exception 'TRANSPORT_VERSION_CONFLICT' using errcode='40001';end if;
 if jsonb_typeof(p_input) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_input) k where not(k=any(array['mode','operator','route_no','from_station','to_station','dep_local','dep_tz','arr_local','arr_tz','platform_exit','price_minor','currency','status','verified_on','detailed','legs','minutes']))) then raise exception 'TRANSPORT_INVALID';end if;
 n:=jsonb_populate_record(null::public.transport_segments,p_input);
 n.detailed:=coalesce(n.detailed,false);n.legs:=coalesce(n.legs,'[]');n.mode:=coalesce(n.mode,'unknown');n.status:=coalesce(n.status,'estimate');
 if not app_transport.validate(n.detailed,n.legs) then raise exception 'TRANSPORT_INVALID';end if;
 if n.detailed then n.minutes:=null;end if;
 if p_id is null then
 insert into public.transport_segments(trip_id,mode,operator,route_no,from_station,to_station,dep_local,dep_tz,arr_local,arr_tz,platform_exit,price_minor,currency,status,verified_on,detailed,legs,minutes)
 values(p_trip,n.mode,n.operator,n.route_no,n.from_station,n.to_station,n.dep_local,n.dep_tz,n.arr_local,n.arr_tz,n.platform_exit,n.price_minor,n.currency,n.status,n.verified_on,n.detailed,n.legs,n.minutes) returning * into result;
 else
 update public.transport_segments set mode=n.mode,operator=n.operator,route_no=n.route_no,from_station=n.from_station,to_station=n.to_station,dep_local=n.dep_local,dep_tz=n.dep_tz,arr_local=n.arr_local,arr_tz=n.arr_tz,platform_exit=n.platform_exit,price_minor=n.price_minor,currency=n.currency,status=n.status,verified_on=n.verified_on,detailed=n.detailed,legs=n.legs,minutes=n.minutes where id=p_id returning * into result;
 end if;
 perform app_phase1.audit('transport.save','trip',p_trip);
 return to_jsonb(result);
end $$;
revoke all on function app_transport.validate(boolean,jsonb) from public,anon,authenticated;
grant execute on function app_transport.validate(boolean,jsonb) to authenticated;
revoke all on function public.app_save_transport(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.app_save_transport(uuid,uuid,integer,jsonb) to authenticated;
-- Keep old simple clients working while requiring the RPC for new detail columns.
revoke insert,update on public.transport_segments from authenticated;
grant insert(id,trip_id,mode,operator,route_no,from_station,to_station,dep_local,dep_tz,arr_local,arr_tz,platform_exit,price_minor,currency,status,verified_on),update(trip_id,mode,operator,route_no,from_station,to_station,dep_local,dep_tz,arr_local,arr_tz,platform_exit,price_minor,currency,status,verified_on,version) on public.transport_segments to authenticated;
