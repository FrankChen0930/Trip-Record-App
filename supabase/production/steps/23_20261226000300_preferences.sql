-- Production copy. Source: supabase/phase4/20261226000300_preferences.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- B07: private defaults and per-trip overrides. Sharing is an explicit value snapshot.

create schema if not exists app_preferences;
revoke all on schema app_preferences from public,anon,authenticated;
create table if not exists app_preferences.state(singleton boolean primary key default true check(singleton),enabled boolean not null);
insert into app_preferences.state values(true,true) on conflict(singleton) do update set enabled=true;
create table if not exists app_preferences.defaults(
 member_id uuid primary key references public.trip_members(id) on delete cascade,
 version integer not null default 0, values jsonb not null default '{}'
);
create table if not exists app_preferences.trip_values(
 trip_id uuid references public.trips(id) on delete cascade,
 member_id uuid references public.trip_members(id) on delete cascade,
 version integer not null default 0, values jsonb not null default '{}',
 shared_values jsonb not null default '{}',primary key(trip_id,member_id)
);
alter table app_preferences.defaults enable row level security;
alter table app_preferences.trip_values enable row level security;
revoke all on all tables in schema app_preferences from public,anon,authenticated;
create or replace function app_preferences.guard(p_trip uuid) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not exists(select 1 from app_preferences.state where enabled) or not coalesce(public.app_is_active_member(),false)
 or (p_trip is not null and not coalesce(public.app_trip_role(p_trip) in ('organizer','participant'),false)) then
 raise exception 'PREFERENCES_FORBIDDEN' using errcode='42501';end if;
end $$;
create or replace function public.app_preferences_read(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d app_preferences.defaults; t app_preferences.trip_values; begin
 perform app_preferences.guard(p_trip);
 select * into d from app_preferences.defaults where member_id=public.app_current_member_id();
 select * into t from app_preferences.trip_values where trip_id=p_trip and member_id=public.app_current_member_id();
 return jsonb_build_object('default_version',coalesce(d.version,0),'version',coalesce(t.version,0),
 'defaults',coalesce(d.values,'{}'),'overrides',coalesce(t.values,'{}'),
 'effective',coalesce(d.values,'{}')||coalesce(t.values,'{}'),'shared',coalesce(t.shared_values,'{}'));
end $$;
create or replace function public.app_preferences_shared(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 if p_trip is null then raise exception 'PREFERENCES_FORBIDDEN' using errcode='42501';end if;
 perform app_preferences.guard(p_trip);
 return coalesce((select jsonb_agg(jsonb_build_object('member_id',v.member_id,'nickname',m.nickname,'values',v.shared_values) order by v.member_id)
 from app_preferences.trip_values v join public.trip_members m on m.id=v.member_id
 join public.trips t on t.id=v.trip_id
 where v.trip_id=p_trip and m.status='active' and v.shared_values<>'{}'
 and (t.organizer_member_id=m.id or exists(select 1 from public.trip_participants p where p.trip_id=p_trip and p.member_id=m.id))),'[]');
end $$;
create or replace function public.app_preferences_write(p_trip uuid,p_version integer,p_values jsonb,p_share text[],p_default_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m uuid; old app_preferences.trip_values; d app_preferences.defaults; k text; v jsonb; sharing jsonb:='{}'; effective jsonb;
 allowed constant text[]:=array['pace','departAfter','returnBefore','dailyPlaceCount','walkingMinutes','transport','queueMinutes','dietaryNeeds','shopping','dailyBudget','allowSubgroups','freeMinutes','rainBackup'];
begin
 -- Serialize first creation, defaults and trip writes for the authenticated owner.
 perform 1 from public.trip_members where user_id=auth.uid() for update;
 if p_trip is not null then perform 1 from public.trips where id=p_trip for update;end if;
 perform app_preferences.guard(p_trip);m:=public.app_current_member_id();
 if jsonb_typeof(p_values) is distinct from 'object' or p_share is null then raise exception 'PREFERENCES_INVALID';end if;
 for k,v in select * from jsonb_each(p_values) loop
 if not(k=any(allowed)) or jsonb_typeof(v)<>'string' or length(btrim(v#>>'{}')) not between 1 and 500 then raise exception 'PREFERENCES_INVALID';end if;
 end loop;
 if exists(select 1 from unnest(p_share) f where f is null or not(f=any(allowed))) or cardinality(p_share)>13 then raise exception 'PREFERENCES_INVALID';end if;
 select * into d from app_preferences.defaults where member_id=m;
 if p_trip is null then
 if cardinality(p_share)<>0 then raise exception 'PREFERENCES_INVALID';end if;
 if p_version is distinct from coalesce(d.version,0) then raise exception 'PREFERENCES_VERSION_CONFLICT' using errcode='40001';end if;
 insert into app_preferences.defaults values(m,1,p_values) on conflict(member_id) do update set version=app_preferences.defaults.version+1,values=excluded.values;
 else
 if p_default_version is distinct from coalesce(d.version,0) then raise exception 'PREFERENCES_VERSION_CONFLICT' using errcode='40001';end if;
 select * into old from app_preferences.trip_values where trip_id=p_trip and member_id=m;
 if p_version is distinct from coalesce(old.version,0) then raise exception 'PREFERENCES_VERSION_CONFLICT' using errcode='40001';end if;
 effective:=coalesce(d.values,'{}')||p_values;
 foreach k in array p_share loop
 if not(effective ? k) then raise exception 'PREFERENCES_INVALID';end if;
 sharing:=sharing||jsonb_build_object(k,effective->k);
 end loop;
 -- Archived/completed trips still permit removing existing disclosures, never new data.
 if not coalesce(public.app_trip_writable(p_trip),false) and
 (p_values is distinct from coalesce(old.values,'{}') or not(coalesce(old.shared_values,'{}') @> sharing)) then
 raise exception 'PREFERENCES_FORBIDDEN' using errcode='42501';end if;
 insert into app_preferences.trip_values values(p_trip,m,1,p_values,sharing)
 on conflict(trip_id,member_id) do update set version=app_preferences.trip_values.version+1,values=excluded.values,shared_values=excluded.shared_values;
 end if;
 -- No preference values or disclosure names in audit metadata.
 perform app_phase1.audit('preferences.save',case when p_trip is null then 'member' else 'trip' end,coalesce(p_trip,m));
 return public.app_preferences_read(p_trip);
end $$;
revoke all on function app_preferences.guard(uuid) from public,anon,authenticated;
revoke all on function public.app_preferences_read(uuid),public.app_preferences_shared(uuid),public.app_preferences_write(uuid,integer,jsonb,text[],integer) from public,anon,authenticated;
grant execute on function public.app_preferences_read(uuid),public.app_preferences_shared(uuid),public.app_preferences_write(uuid,integer,jsonb,text[],integer) to authenticated;
