-- Production copy. Source: supabase/phase2/20261226000300_travel_bookings.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT / NOT APPLIED. Inferred baseline + hotfix required; production catalog NOT verified.
-- Spec §1.2, §2.1, §5.1–5.4. Never moves legacy trip_accommodations data.

create function public.travel_can_edit(trip uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare allowed boolean;
begin
 if not exists(select 1 from public.trips t where t.id=trip
   and coalesce(to_jsonb(t)->>'manual_lifecycle',to_jsonb(t)->>'lifecycle','planning') not in ('completed','archived')) then
   return false;
 end if;
 if to_regprocedure('public.app_can_edit_trip(uuid)') is not null then
   execute 'select public.app_can_edit_trip($1)' into allowed using trip;
   return allowed;
 end if;
 -- Hotfix baseline has group collaboration only, no observer/participant distinction.
 return public.app_can_access_trip(trip);
end $$;
create function public.travel_can_read(trip uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare allowed boolean;
begin
 if to_regprocedure('public.app_can_read_trip(uuid)') is not null then
   execute 'select public.app_can_read_trip($1)' into allowed using trip;
   return allowed;
 end if;
 return public.app_can_access_trip(trip);
end $$;
-- A retained holder/grant must not turn group observer access into private ticket access.
create function public.travel_can_read_private(trip uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare allowed boolean;
begin
 if to_regprocedure('public.app_trip_role(uuid)') is not null then
   execute 'select public.app_trip_role($1) in (''organizer'',''participant'')' into allowed using trip;
   return allowed;
 end if;
 return public.app_can_access_trip(trip);
end $$;
create table public.flight_segments (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
 airline text, flight_no text, dep_airport text, arr_airport text, dep_terminal text, arr_terminal text,
 dep_local timestamp not null, dep_tz text not null, arr_local timestamp not null, arr_tz text not null,
 cabin text, notes text, created_by uuid not null default public.app_current_member_id() references public.trip_members(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1 check(version>0)
);
create table public.flight_segment_passengers (
 segment_id uuid not null references public.flight_segments(id) on delete cascade,
 member_id uuid not null references public.trip_members(id), primary key(segment_id,member_id)
);
create table public.lodging_stays (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id), name text not null,
 address text, map_url text, check_in_local timestamp not null, check_out_local timestamp not null, tz text not null,
 breakfast boolean not null default false, notes text, free_cancel_until timestamptz,
 total_price_minor bigint check(total_price_minor>=0), currency text check(currency ~ '^[A-Z]{3}$'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1 check(version>0),
 check(check_out_local>check_in_local)
);
create table public.lodging_stay_members (
 stay_id uuid not null references public.lodging_stays(id) on delete cascade,
 member_id uuid not null references public.trip_members(id), primary key(stay_id,member_id)
);
create table public.transport_segments (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
 mode text not null check(mode in ('walk','metro','bus','taxi','ride_hail','car','motorcycle','bicycle','airport_express','train','high_speed_rail','coach','ferry','charter','rental','unknown')),
 operator text, route_no text, from_station text, to_station text,
 dep_local timestamp, dep_tz text, arr_local timestamp, arr_tz text, platform_exit text,
 price_minor bigint check(price_minor>=0), currency text check(currency ~ '^[A-Z]{3}$'),
 status text not null default 'estimate' check(status in ('timetable','estimate','verified')), verified_on date,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1 check(version>0),
 check(status<>'verified' or verified_on is not null), check((dep_local is null)=(dep_tz is null)), check((arr_local is null)=(arr_tz is null))
);
create table public.wallet_items (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
 category text not null check(category in ('flight','lodging','transport','ticket','experience','restaurant','rental','internet','insurance','other')),
 title text not null, use_local timestamp, tz text,
 ref_type text check(ref_type in ('flight_segment','lodging_stay','transport_segment')), ref_id uuid,
 reservation_status text not null default 'draft' check(reservation_status in ('draft','reserved','cancelled')),
 payment_status text not null default 'unpaid' check(payment_status in ('unpaid','partial','paid','refunded')),
 ticket_status text not null default 'not_received' check(ticket_status in ('not_received','received','used')),
 created_by uuid not null default public.app_current_member_id() references public.trip_members(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1 check(version>0),
 check((ref_type is null)=(ref_id is null)), check((use_local is null)=(tz is null))
);
create table public.wallet_item_holders (
 wallet_item_id uuid not null references public.wallet_items(id) on delete cascade,
 member_id uuid not null references public.trip_members(id), primary key(wallet_item_id,member_id)
);
create table public.booking_private_details (
 id uuid primary key default gen_random_uuid(), owner_member_id uuid not null default public.app_current_member_id() references public.trip_members(id),
 ref_type text not null check(ref_type in ('flight_segment','lodging_stay','transport_segment','wallet_item')), ref_id uuid not null,
 booking_code text, e_ticket_no text, seat text, baggage text, price_minor bigint check(price_minor>=0), currency text check(currency ~ '^[A-Z]{3}$'),
 platform text, file_path text, ticket_url text, shared_with uuid[] not null default '{}',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1 check(version>0),
 unique(owner_member_id,ref_type,ref_id)
);
create index on public.flight_segments(trip_id);
create index on public.lodging_stays(trip_id);
create index on public.transport_segments(trip_id);
create index on public.wallet_items(trip_id);
create index on public.booking_private_details(ref_type,ref_id);
-- Definer predicates avoid RLS recursion. Only booleans escape; all identities come from auth.
create function public.travel_wallet_read(item uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.wallet_items w where w.id=item and public.travel_can_read_private(w.trip_id)
 and (w.created_by=public.app_current_member_id() or exists(select 1 from public.wallet_item_holders h
 where h.wallet_item_id=w.id and h.member_id=public.app_current_member_id())))
$$;
create function public.travel_ref_trip(kind text, ref uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select refs.trip_id from (select trip_id from public.flight_segments where kind='flight_segment' and id=ref
 union all select trip_id from public.lodging_stays where kind='lodging_stay' and id=ref
 union all select trip_id from public.transport_segments where kind='transport_segment' and id=ref
 union all select trip_id from public.wallet_items where kind='wallet_item' and id=ref) refs
 where public.travel_can_read(refs.trip_id)
$$;
-- B10: a booking row is visible only to its passengers, even to an organizer.
create function public.travel_flight_read(segment uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.flight_segments f join public.flight_segment_passengers p on p.segment_id=f.id
 where f.id=segment and p.member_id=public.app_current_member_id() and public.travel_can_read_private(f.trip_id))
$$;
revoke all on function public.travel_flight_read(uuid) from public,anon;
grant execute on function public.travel_flight_read(uuid) to authenticated;
-- Only the booking creator may assign passengers. A non-passenger participant
-- must not self-grant visibility to a guessed/previously known flight ID.
create function public.travel_flight_assign(segment uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.flight_segments f where f.id=segment
 and f.created_by=public.app_current_member_id() and public.travel_can_edit(f.trip_id))
$$;
revoke all on function public.travel_flight_assign(uuid) from public,anon;
grant execute on function public.travel_flight_assign(uuid) to authenticated;
-- Validate referenced rows, same-trip links, zones and elapsed times at the DB boundary.
create function public.travel_validate() returns trigger language plpgsql set search_path='' as $$
declare data jsonb; zone text; dep timestamptz; arr timestamptz;
begin
 data=to_jsonb(new);
 foreach zone in array array[data->>'tz',data->>'dep_tz',data->>'arr_tz'] loop
   if zone is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name=zone) then
     raise exception 'TRAVEL_INVALID_TIMEZONE' using errcode='23514';
   end if;
 end loop;
 if data->>'dep_local' is not null and data->>'arr_local' is not null then
   dep=(data->>'dep_local')::timestamp at time zone (data->>'dep_tz');
   arr=(data->>'arr_local')::timestamp at time zone (data->>'arr_tz');
   if arr<dep then raise exception 'TRAVEL_INVALID_DURATION' using errcode='23514'; end if;
 end if;
 if data->>'ref_id' is not null then
   if public.travel_ref_trip(data->>'ref_type',(data->>'ref_id')::uuid) is null then
     raise exception 'TRAVEL_INVALID_REFERENCE' using errcode='23514';
   end if;
   if tg_table_name='wallet_items' and public.travel_ref_trip(data->>'ref_type',(data->>'ref_id')::uuid)<>(data->>'trip_id')::uuid then
     raise exception 'TRAVEL_CROSS_TRIP_REFERENCE' using errcode='23514';
   end if;
 end if;
 return new;
end $$;
-- Protect immutable ownership/parent and bump versions even if caller forgets to do so.
create function public.travel_guard_update() returns trigger language plpgsql set search_path='' as $$
begin
 if new.id<>old.id or new.created_at<>old.created_at
 or to_jsonb(new)->'trip_id' is distinct from to_jsonb(old)->'trip_id'
 or to_jsonb(new)->'created_by' is distinct from to_jsonb(old)->'created_by'
 or to_jsonb(new)->'owner_member_id' is distinct from to_jsonb(old)->'owner_member_id'
 or (tg_table_name='booking_private_details' and (to_jsonb(new)->'ref_id' is distinct from to_jsonb(old)->'ref_id' or to_jsonb(new)->'ref_type' is distinct from to_jsonb(old)->'ref_type')) then
 raise exception 'TRAVEL_IMMUTABLE_PARENT' using errcode='42501'; end if;
 -- §2.3: archival must still allow privacy revocation, without reopening content edits/grants.
 if tg_table_name='booking_private_details' and not public.travel_can_edit(public.travel_ref_trip(to_jsonb(new)->>'ref_type',(to_jsonb(new)->>'ref_id')::uuid)) then
   if (to_jsonb(new)-array['shared_with','updated_at','version']) is distinct from (to_jsonb(old)-array['shared_with','updated_at','version'])
   or not new.shared_with <@ old.shared_with then
     raise exception 'TRAVEL_LOCKED_PRIVATE_CONTENT' using errcode='42501';
   end if;
 end if;
 new.version=old.version+1; new.updated_at=now(); return new;
end $$;
create trigger travel_validate before insert or update on public.flight_segments for each row execute function public.travel_validate();
create trigger travel_version before update on public.flight_segments for each row execute function public.travel_guard_update();
create trigger travel_validate before insert or update on public.lodging_stays for each row execute function public.travel_validate();
create trigger travel_version before update on public.lodging_stays for each row execute function public.travel_guard_update();
create trigger travel_validate before insert or update on public.transport_segments for each row execute function public.travel_validate();
create trigger travel_version before update on public.transport_segments for each row execute function public.travel_guard_update();
create trigger travel_validate before insert or update on public.wallet_items for each row execute function public.travel_validate();
create trigger travel_version before update on public.wallet_items for each row execute function public.travel_guard_update();
create trigger travel_validate before insert or update on public.booking_private_details for each row execute function public.travel_validate();
create trigger travel_version before update on public.booking_private_details for each row execute function public.travel_guard_update();
alter table public.flight_segments enable row level security;
create policy travel_read on public.flight_segments for select to authenticated using(public.travel_flight_read(id));
create policy travel_insert on public.flight_segments for insert to authenticated with check(public.travel_can_edit(trip_id) and created_by=public.app_current_member_id());
create policy travel_update on public.flight_segments for update to authenticated using(public.travel_can_edit(trip_id)) with check(public.travel_can_edit(trip_id));
-- Deletion/restore is deferred: no DELETE grant tonight.
alter table public.lodging_stays enable row level security;
create policy travel_read on public.lodging_stays for select to authenticated using(public.travel_can_read_private(trip_id));
create policy travel_insert on public.lodging_stays for insert to authenticated with check(public.travel_can_edit(trip_id));
create policy travel_update on public.lodging_stays for update to authenticated using(public.travel_can_edit(trip_id)) with check(public.travel_can_edit(trip_id));
-- Deletion/restore is deferred: no DELETE grant tonight.
alter table public.transport_segments enable row level security;
create policy travel_read on public.transport_segments for select to authenticated using(public.travel_can_read_private(trip_id));
create policy travel_insert on public.transport_segments for insert to authenticated with check(public.travel_can_edit(trip_id));
create policy travel_update on public.transport_segments for update to authenticated using(public.travel_can_edit(trip_id)) with check(public.travel_can_edit(trip_id));
-- Deletion/restore is deferred: no DELETE grant tonight.
alter table public.wallet_items enable row level security;
create policy travel_read on public.wallet_items for select to authenticated using(public.travel_wallet_read(id));
create policy travel_insert on public.wallet_items for insert to authenticated with check(public.travel_can_edit(trip_id) and created_by=public.app_current_member_id());
create policy travel_update on public.wallet_items for update to authenticated using(public.travel_can_edit(trip_id) and public.travel_wallet_read(id)) with check(public.travel_can_edit(trip_id) and public.travel_wallet_read(id));
alter table public.flight_segment_passengers enable row level security;
create policy travel_read on public.flight_segment_passengers for select to authenticated using(public.travel_flight_read(segment_id) and member_id=public.app_current_member_id());
create policy travel_insert on public.flight_segment_passengers for insert to authenticated with check(public.travel_flight_assign(segment_id) and public.app_can_read_member(member_id));
alter table public.lodging_stay_members enable row level security;
create policy travel_read on public.lodging_stay_members for select to authenticated using(public.travel_can_read_private(public.travel_ref_trip('lodging_stay',stay_id)));
create policy travel_insert on public.lodging_stay_members for insert to authenticated with check(public.travel_can_edit(public.travel_ref_trip('lodging_stay',stay_id)) and public.app_can_read_member(member_id));
alter table public.wallet_item_holders enable row level security;
create policy travel_read on public.wallet_item_holders for select to authenticated using(public.travel_wallet_read(wallet_item_id));
create policy travel_insert on public.wallet_item_holders for insert to authenticated with check(public.travel_can_edit(public.travel_ref_trip('wallet_item',wallet_item_id)) and exists(select 1 from public.wallet_items w where w.id=wallet_item_id and w.created_by=public.app_current_member_id()) and public.app_can_read_member(member_id));
alter table public.booking_private_details enable row level security;
create policy travel_read on public.booking_private_details for select to authenticated using(
 public.travel_can_read_private(public.travel_ref_trip(ref_type,ref_id))
 and (owner_member_id=public.app_current_member_id() or public.app_current_member_id()=any(shared_with)));
create policy travel_insert on public.booking_private_details for insert to authenticated with check(
 owner_member_id=public.app_current_member_id() and public.travel_can_edit(public.travel_ref_trip(ref_type,ref_id))
 and (ref_type<>'wallet_item' or public.travel_wallet_read(ref_id)));
create policy travel_update on public.booking_private_details for update to authenticated using(
 owner_member_id=public.app_current_member_id() and public.travel_can_read_private(public.travel_ref_trip(ref_type,ref_id)))
 with check(owner_member_id=public.app_current_member_id() and public.travel_can_read_private(public.travel_ref_trip(ref_type,ref_id)));
-- Status projection is intentionally owner-executed with a mandatory organizer predicate.
-- No organizer field exists in the verified baseline: absent field => zero rows, never admin fallback.
create view public.travel_preparation_status with (security_barrier=true) as
 select w.trip_id,h.member_id,w.category,w.reservation_status,w.payment_status,w.ticket_status
 from public.wallet_items w join public.wallet_item_holders h on h.wallet_item_id=w.id
 join public.trips t on t.id=w.trip_id
 where public.travel_can_read_private(w.trip_id) and to_jsonb(t)->>'organizer_member_id'=public.app_current_member_id()::text;
revoke all on public.travel_preparation_status from public,anon,authenticated;
grant select on public.travel_preparation_status to authenticated;
revoke all on public.flight_segments from public,anon,authenticated;
grant select,insert,update on public.flight_segments to authenticated;
revoke all on public.flight_segment_passengers from public,anon,authenticated;
grant select,insert on public.flight_segment_passengers to authenticated;
revoke all on public.lodging_stays from public,anon,authenticated;
grant select,insert,update on public.lodging_stays to authenticated;
revoke all on public.lodging_stay_members from public,anon,authenticated;
grant select,insert on public.lodging_stay_members to authenticated;
revoke all on public.transport_segments from public,anon,authenticated;
grant select,insert,update on public.transport_segments to authenticated;
revoke all on public.wallet_items from public,anon,authenticated;
grant select,insert,update on public.wallet_items to authenticated;
revoke all on public.wallet_item_holders from public,anon,authenticated;
grant select,insert on public.wallet_item_holders to authenticated;
revoke all on public.booking_private_details from public,anon,authenticated;
grant select,insert,update on public.booking_private_details to authenticated;
revoke all on function public.travel_can_edit(uuid) from public,anon,authenticated;
grant execute on function public.travel_can_edit(uuid) to authenticated;
revoke all on function public.travel_can_read(uuid) from public,anon,authenticated;
grant execute on function public.travel_can_read(uuid) to authenticated;
revoke all on function public.travel_can_read_private(uuid) from public,anon,authenticated;
grant execute on function public.travel_can_read_private(uuid) to authenticated;
revoke all on function public.travel_wallet_read(uuid) from public,anon,authenticated;
grant execute on function public.travel_wallet_read(uuid) to authenticated;
revoke all on function public.travel_ref_trip(text,uuid) from public,anon,authenticated;
grant execute on function public.travel_ref_trip(text,uuid) to authenticated;
revoke all on function public.travel_guard_update() from public,anon,authenticated;
revoke all on function public.travel_validate() from public,anon,authenticated;
-- Optional cumulative Phase 1 fence also covers future definer RPC writes.
-- Standalone hotfix+travel rehearsal retains its original lifecycle predicates.
do $$ declare t text; begin
 if to_regprocedure('app_phase1.content_lifecycle_guard()') is not null then
  foreach t in array array['flight_segments','flight_segment_passengers','lodging_stays','lodging_stay_members','transport_segments','wallet_items','wallet_item_holders','booking_private_details'] loop
   execute format('create trigger phase1_lifecycle before insert or update or delete on public.%I for each row execute function app_phase1.content_lifecycle_guard()',t);
  end loop;
 end if;
end $$;
