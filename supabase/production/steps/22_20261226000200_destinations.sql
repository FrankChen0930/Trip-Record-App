-- Production copy. Source: supabase/phase4/20261226000200_destinations.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- B06 / LOCAL ONLY. Ordered segments and Day 0 belong to the trip, never a device.

create schema if not exists app_destinations;
revoke all on schema app_destinations from public,anon,authenticated;
create table if not exists app_destinations.state(singleton boolean primary key default true check(singleton),enabled boolean not null);
revoke all on app_destinations.state from public,anon,authenticated;
insert into app_destinations.state values(true,true) on conflict(singleton) do update set enabled=true;
create table if not exists app_destinations.settings(
 trip_id uuid primary key references public.trips(id) on delete cascade,
 day_zero boolean not null default false
);
create table if not exists app_destinations.segments(
 trip_id uuid references app_destinations.settings(trip_id) on delete cascade,
 position integer not null check(position between 1 and 50),
 country text not null check(length(btrim(country)) between 1 and 80),
 city text not null check(length(btrim(city)) between 1 and 100),
 start_date date not null,end_date date not null check(end_date>=start_date),
 language text not null check(language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$' and length(language)<=35),
 currency text not null check(currency in ('TWD','KRW','JPY','USD','EUR')),
 timezone text not null,
 lat double precision not null check(lat between -90 and 90),
 lng double precision not null check(lng between -180 and 180),
 primary key(trip_id,position)
);
alter table app_destinations.settings enable row level security;
alter table app_destinations.segments enable row level security;
revoke all on app_destinations.settings,app_destinations.segments from public,anon,authenticated;
create or replace function public.app_destinations_read(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not exists(select 1 from app_destinations.state where enabled) then raise exception 'DESTINATIONS_DISABLED' using errcode='42501'; end if;
 if not coalesce(public.app_trip_role(p_trip) in ('organizer','participant'),false) then raise exception 'DESTINATIONS_FORBIDDEN' using errcode='42501'; end if;
 return (select jsonb_build_object('version',t.version,'day_zero',coalesce(s.day_zero,false),'segments',coalesce((select jsonb_agg(to_jsonb(d)-'trip_id'-'position' order by position) from app_destinations.segments d where d.trip_id=p_trip),'[]')) from public.trips t left join app_destinations.settings s on s.trip_id=t.id where t.id=p_trip);
end $$;
create or replace function public.app_destinations_write(p_trip uuid,p_version integer,p_day_zero boolean,p_segments jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips; s jsonb; pos integer:=0; previous_start date; first_date date; last_date date; begin
 perform app_phase1.require_operations();
 perform 1 from public.trip_members where user_id=auth.uid() for share;
 select * into t from public.trips where id=p_trip for update;
 if not exists(select 1 from app_destinations.state where enabled) then raise exception 'DESTINATIONS_DISABLED' using errcode='42501'; end if;
 if not coalesce(public.app_trip_writable(p_trip),false) then raise exception 'DESTINATIONS_FORBIDDEN' using errcode='42501'; end if;
 if p_version is distinct from t.version then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 if p_day_zero is null or jsonb_typeof(p_segments) is distinct from 'array' or jsonb_array_length(p_segments)>50 then raise exception 'DESTINATIONS_INVALID'; end if;
 insert into app_destinations.settings values(p_trip,p_day_zero) on conflict(trip_id) do update set day_zero=excluded.day_zero;
 delete from app_destinations.segments where trip_id=p_trip;
 for s in select value from jsonb_array_elements(p_segments) loop
  pos:=pos+1;
  if jsonb_typeof(s)<>'object' or not(s ?& array['country','city','start_date','end_date','language','currency','timezone','lat','lng']) then raise exception 'DESTINATIONS_INVALID'; end if;
  first_date:=(s->>'start_date')::date;last_date:=(s->>'end_date')::date;
  if first_date<t.start_date or last_date>coalesce(t.end_date,t.start_date) or first_date<previous_start then raise exception 'DESTINATIONS_DATE_RANGE'; end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=s->>'timezone') then raise exception 'DESTINATIONS_TIMEZONE'; end if;
  insert into app_destinations.segments values(p_trip,pos,s->>'country',s->>'city',first_date,last_date,s->>'language',s->>'currency',s->>'timezone',(s->>'lat')::double precision,(s->>'lng')::double precision);
  previous_start:=first_date;
 end loop;
 update public.trips set name=name where id=p_trip;
 perform app_phase1.audit('destinations.save','trip',p_trip);
 return public.app_destinations_read(p_trip);
end $$;
-- Preserve the original currency on new plan estimates when segments change.
alter table public.trip_bucket_list add column if not exists price_currency text check(price_currency in ('TWD','KRW','JPY','USD','EUR'));
grant select(price_currency) on public.trip_bucket_list to authenticated;
create or replace function public.app_destination_candidate(p_trip uuid,p_version integer,p_data jsonb,p_currency text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; begin
 perform app_phase1.require_operations();
 if not exists(select 1 from app_destinations.state where enabled) then raise exception 'DESTINATIONS_DISABLED' using errcode='42501'; end if;
 if p_currency is null or p_currency not in ('TWD','KRW','JPY','USD','EUR') then raise exception 'DESTINATIONS_CURRENCY'; end if;
 result:=public.app_pretrip_write(p_trip,'candidate',p_data,p_version);
 update public.trip_bucket_list set price_currency=p_currency where id=(result->>'id')::uuid and trip_id=p_trip;
 return result;
end $$;
revoke all on function public.app_destination_candidate(uuid,integer,jsonb,text) from public,anon,authenticated;
grant execute on function public.app_destination_candidate(uuid,integer,jsonb,text) to authenticated;
-- Supabase public-schema default privileges include API roles: revoke all explicitly.
revoke all on function public.app_destinations_read(uuid),public.app_destinations_write(uuid,integer,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.app_destinations_read(uuid),public.app_destinations_write(uuid,integer,boolean,jsonb) to authenticated;
