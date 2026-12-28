-- Production copy. Source: supabase/phase4/20261226000500_lodging_allocation.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- B11. Append only; private access instructions remain in booking_private_details.

alter table public.lodging_stays add column if not exists rooms jsonb not null default '[]';
create schema if not exists app_lodging;
revoke all on schema app_lodging from public,anon,authenticated;
create or replace function app_lodging.valid(p_rooms jsonb,p_members uuid[],p_total bigint,p_currency text) returns boolean
language plpgsql immutable set search_path='' as $$
declare room jsonb; member jsonb; assigned uuid[]:='{}'; amount numeric:=0;
begin
 if jsonb_typeof(p_rooms) is distinct from 'array' then return false;end if;
 if p_rooms='[]' then return true;end if;
 if jsonb_array_length(p_rooms)>50 or p_total is null or p_currency is null then return false;end if;
 for room in select value from jsonb_array_elements(p_rooms) loop
  if jsonb_typeof(room) is distinct from 'object' or not(room ?& array['name','room_type','price_minor','member_ids'])
   or exists(select 1 from jsonb_object_keys(room) k where not(k=any(array['name','room_type','price_minor','member_ids'])))
   or jsonb_typeof(room->'name') is distinct from 'string' or length(btrim(room->>'name')) not between 1 and 100
   or jsonb_typeof(room->'room_type') is distinct from 'string' or length(room->>'room_type')>100
   or jsonb_typeof(room->'price_minor') is distinct from 'number' or (room->>'price_minor') !~ '^[0-9]+$'
   or (room->>'price_minor')::numeric>9007199254740991
   or jsonb_typeof(room->'member_ids') is distinct from 'array' or jsonb_array_length(room->'member_ids')=0 then return false;end if;
  amount:=amount+(room->>'price_minor')::numeric;
  for member in select value from jsonb_array_elements(room->'member_ids') loop
   if jsonb_typeof(member) is distinct from 'string' or (member#>>'{}')::uuid=any(assigned) then return false;end if;
   assigned:=array_append(assigned,(member#>>'{}')::uuid);
  end loop;
 end loop;
 return amount=p_total and amount<=9007199254740991 and assigned @> p_members and assigned <@ p_members and cardinality(assigned)=cardinality(p_members);
exception when others then return false;
end $$;
-- Deferred validation also protects older booking RPCs and member-link writes.
create or replace function app_lodging.check_allocation() returns trigger
language plpgsql security definer set search_path='' as $$
declare stay uuid; row public.lodging_stays; members uuid[];
begin
 stay:=case when tg_table_name='lodging_stays' then (coalesce(to_jsonb(new),to_jsonb(old))->>'id')::uuid else (coalesce(to_jsonb(new),to_jsonb(old))->>'stay_id')::uuid end;
 select * into row from public.lodging_stays where id=stay;
 if not found then return null;end if;
 select coalesce(array_agg(member_id),'{}') into members from public.lodging_stay_members where stay_id=stay;
 if not app_lodging.valid(row.rooms,members,row.total_price_minor,row.currency) then raise exception 'LODGING_ALLOCATION_INVALID' using errcode='23514';end if;
 return null;
end $$;
drop trigger if exists lodging_allocation on public.lodging_stays;
create constraint trigger lodging_allocation after insert or update on public.lodging_stays deferrable initially deferred for each row execute function app_lodging.check_allocation();
drop trigger if exists lodging_allocation_members on public.lodging_stay_members;
create constraint trigger lodging_allocation_members after insert or update or delete on public.lodging_stay_members deferrable initially deferred for each row execute function app_lodging.check_allocation();
create or replace function public.app_save_lodging(p_id uuid,p_version integer,p_input jsonb,p_members uuid[],p_rooms jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare trip uuid; result jsonb; member uuid;
begin
 perform app_phase1.require_operations();
 trip:=(p_input->>'trip_id')::uuid;
 perform 1 from public.trips where id=trip for update;
 perform app_phase1.require_operations();
 if not coalesce(public.app_is_active_member() and public.app_trip_role(trip) in ('organizer','participant') and public.app_trip_writable(trip),false) then raise exception 'LODGING_FORBIDDEN' using errcode='42501';end if;
 if p_id is null and p_version is not null then raise exception 'TRAVEL_VERSION_CONFLICT' using errcode='40001';end if;
 if p_members is null or cardinality(p_members)<>(select count(distinct m) from unnest(p_members) m)
 or not app_lodging.valid(p_rooms,p_members,(p_input->>'total_price_minor')::bigint,p_input->>'currency') then raise exception 'LODGING_ALLOCATION_INVALID' using errcode='23514';end if;
 foreach member in array p_members loop
  -- Unbound companions share rooms and costs too; only participation in this trip matters.
  if not exists(select 1 from public.trip_participants p where p.trip_id=trip and p.member_id=member) then raise exception 'TRAVEL_INVALID_MEMBER' using errcode='23514';end if;
 end loop;
 result:=public.app_save_travel_booking('stay',p_id,p_version,p_input,p_members);
 -- The existing version trigger remains authoritative for both updates.
 update public.lodging_stays set rooms=p_rooms where id=(result->>'id')::uuid returning to_jsonb(lodging_stays) into result;
 return result;
end $$;
revoke all on function app_lodging.valid(jsonb,uuid[],bigint,text) from public,anon,authenticated;
revoke all on function app_lodging.check_allocation() from public,anon,authenticated;
revoke all on function public.app_save_lodging(uuid,integer,jsonb,uuid[],jsonb) from public,anon,authenticated;
grant execute on function public.app_save_lodging(uuid,integer,jsonb,uuid[],jsonb) to authenticated;
revoke insert,update on public.lodging_stays from authenticated;
grant insert(id,trip_id,name,address,map_url,check_in_local,check_out_local,tz,breakfast,notes,free_cancel_until,total_price_minor,currency),update(trip_id,name,address,map_url,check_in_local,check_out_local,tz,breakfast,notes,free_cancel_until,total_price_minor,currency,version) on public.lodging_stays to authenticated;
