-- Production copy. Source: supabase/phase1/20261226000700_owner_maintenance.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- Human-only, single-trip, read-summary scope. Never changes normal RLS or MCP grants.

create table if not exists app_phase1.owner_maintenance (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, trip_id uuid not null references public.trips(id),
 reason text not null, started_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null, ended_at timestamptz
);
revoke all on app_phase1.owner_maintenance from public,anon,authenticated;
create or replace function app_phase1.maintenance_owner() returns void language plpgsql security definer set search_path='' as $$
declare claims jsonb := current_setting('request.jwt.claims',true)::jsonb; begin
 perform app_phase1.require_operations();
 if not public.app_is_admin() or claims->>'client_id' is not null or claims->>'channel'='mcp' then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 -- Defense in depth: deployment must ensure MCP uses separate OAuth client claims/DB role.
end $$;
revoke all on function app_phase1.maintenance_owner() from public,anon,authenticated;
create or replace function public.app_begin_owner_maintenance(p_trip uuid,p_reason text,p_minutes integer default 15) returns jsonb language plpgsql security definer set search_path='' as $$
declare claims jsonb:=current_setting('request.jwt.claims',true)::jsonb; recent boolean; s app_phase1.owner_maintenance; begin
 perform app_phase1.maintenance_owner();
 -- Server-authenticated AMR only; no client-supplied reauthenticatedAt parameter.
 select exists(select 1 from jsonb_array_elements(coalesce(claims->'amr','[]')) a where a->>'timestamp' ~ '^[0-9]+$' and to_timestamp((a->>'timestamp')::double precision) between clock_timestamp()-interval '5 minutes' and clock_timestamp()) into recent;
 if claims->>'aal' is distinct from 'aal2' or not recent then raise exception 'REAUTHENTICATION_REQUIRED' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 1 and 500 or p_minutes is null or p_minutes not between 1 and 30 then raise exception 'INVALID_INPUT'; end if;
 if not exists(select 1 from public.trips where id=p_trip) then raise exception 'TARGET_INVALID'; end if;
 insert into app_phase1.owner_maintenance(owner_id,trip_id,reason,expires_at) values(public.app_current_member_id(),p_trip,btrim(p_reason),clock_timestamp()+make_interval(mins=>p_minutes)) returning * into s;
 perform app_phase1.audit('maintenance.entered','trip',p_trip);
 return jsonb_build_object('id',s.id,'tripId',s.trip_id,'expiresAt',s.expires_at,'scope','read_summary','readOnly',true);
end $$;
create or replace function public.app_owner_maintenance(p_session uuid,p_operation text default 'status') returns jsonb language plpgsql security definer set search_path='' as $$
declare s app_phase1.owner_maintenance; result jsonb; begin
 perform app_phase1.maintenance_owner();
 select * into s from app_phase1.owner_maintenance where id=p_session and owner_id=public.app_current_member_id() for update;
 if not found then raise exception 'TARGET_INVALID'; end if;
 if s.ended_at is not null then return jsonb_build_object('active',false); end if;
 if s.expires_at<=clock_timestamp() or p_operation='end' then
  update app_phase1.owner_maintenance set ended_at=clock_timestamp() where id=s.id;
  perform app_phase1.audit(case when s.expires_at<=clock_timestamp() then 'maintenance.expired' else 'maintenance.ended' end,'trip',s.trip_id);
  return jsonb_build_object('active',false);
 end if;
 if p_operation='read_summary' then
  select jsonb_build_object('id',id,'name',name,'startDate',start_date,'endDate',end_date) into result from public.trips where id=s.trip_id;
  perform app_phase1.audit('maintenance.read_summary','trip',s.trip_id);
 elsif p_operation='status' then
  result:=jsonb_build_object('active',true,'id',s.id,'tripId',s.trip_id,'expiresAt',s.expires_at,'readOnly',true);
 else raise exception 'SCOPE_FORBIDDEN' using errcode='42501'; end if;
 return result;
end $$;
-- SQL remains a stub until the trusted human channel can be proven independently of a bearer token.
-- No authenticated EXECUTE: a generic Owner JWT could also be used by an MCP caller.
revoke all on function public.app_begin_owner_maintenance(uuid,text,integer),public.app_owner_maintenance(uuid,text) from public,anon,authenticated;
