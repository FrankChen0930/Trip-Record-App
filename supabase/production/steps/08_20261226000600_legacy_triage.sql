-- Production copy. Source: supabase/phase1/20261226000600_legacy_triage.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- Minimal triage projections, never bypass access to trip contents or owned favorites.
-- This draft has no verified source-group metadata for orphan records: only Owner
-- can list/assign them. Do not infer provenance from a destination or member relation.

create table if not exists app_phase1.legacy_assignments (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('trip','favorite')), target_id uuid not null,
 assigned_to uuid not null, actor_id uuid not null, reason text not null, created_at timestamptz not null default now(), undone_at timestamptz, undone_reason text
);
revoke all on app_phase1.legacy_assignments from public,anon,authenticated;
create or replace function app_phase1.triage_admin() returns boolean language sql stable security definer set search_path='' as $$
 select public.app_is_active_member() and (public.app_is_admin() or exists(select 1 from public.group_members where member_id=public.app_current_member_id() and role='admin'))
$$;
revoke all on function app_phase1.triage_admin() from public,anon,authenticated;
create or replace function public.app_legacy_triage() returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not app_phase1.triage_admin() then raise exception 'GROUP_ADMIN_REQUIRED' using errcode='42501'; end if;
 perform app_phase1.audit('legacy.triage_read','legacy',null);
 return jsonb_build_object('trips',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name)) from public.trips where group_id is null and public.app_is_admin()),'[]'),
 'favorites',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title)) from public.wish_places where found_by is null and public.app_is_admin()),'[]'));
end $$;
create or replace function public.app_assign_legacy(p_kind text,p_target uuid,p_to uuid,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare assignment uuid; begin
 perform app_phase1.require_operations();
 if not app_phase1.triage_admin() then raise exception 'GROUP_ADMIN_REQUIRED' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'INVALID_REASON'; end if;
 lock table public.trip_members in share row exclusive mode;
 lock table public.group_members in share row exclusive mode;
 if p_kind='trip' then
  -- NULL group has no provable source authorization. Destination admin rights are insufficient.
  if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  if not app_phase1.group_admin(p_to) then raise exception 'GROUP_ADMIN_REQUIRED' using errcode='42501'; end if;
  if not exists(select 1 from public.groups where id=p_to) then raise exception 'TARGET_INVALID'; end if;
  -- No inferred participants, organizer, or legacy snapshot rights. Force private until reviewed by a real organizer.
  update public.trips set group_id=p_to,visibility='private',legacy_group_edit=false where id=p_target and group_id is null;
 elsif p_kind='favorite' then
  -- No trustworthy source group exists for an owner-less favorite: Owner alone assigns it.
  if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  if not exists(select 1 from public.trip_members where id=p_to and status='active' and user_id is not null) then raise exception 'TARGET_INVALID'; end if;
  update public.wish_places set found_by=p_to where id=p_target and found_by is null;
 else raise exception 'INVALID_INPUT'; end if;
 if not found then raise exception 'TARGET_INVALID'; end if;
 insert into app_phase1.legacy_assignments(kind,target_id,assigned_to,actor_id,reason) values(p_kind,p_target,p_to,public.app_current_member_id(),btrim(p_reason)) returning id into assignment;
 insert into public.audit_logs(actor_member_id,action,target_type,target_id,metadata) values(public.app_current_member_id(),'legacy.assigned',p_kind,p_target,jsonb_build_object('assignmentId',assignment,'assignedTo',p_to));
 return assignment;
end $$;
create or replace function public.app_undo_legacy_assignment(p_assignment uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare a app_phase1.legacy_assignments; begin
 perform app_phase1.require_operations();
 if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'INVALID_REASON'; end if;
 select * into a from app_phase1.legacy_assignments where id=p_assignment for update;
 if not found then raise exception 'TARGET_INVALID'; end if;
 if a.undone_at is not null then return; end if;
 if a.kind='trip' then
  -- Never reopen visibility or restore former compatibility access on undo.
  update public.trips set group_id=null,visibility='private',legacy_group_edit=false where id=a.target_id and group_id=a.assigned_to and organizer_member_id is null and not exists(select 1 from public.trip_participants where trip_id=a.target_id);
 else
  update public.wish_places set found_by=null where id=a.target_id and found_by=a.assigned_to;
 end if;
 if not found then raise exception 'ASSIGNMENT_CONFLICT'; end if;
 update app_phase1.legacy_assignments set undone_at=now(),undone_reason=btrim(p_reason) where id=a.id;
 perform app_phase1.audit('legacy.assignment_undone',a.kind,a.target_id);
end $$;
revoke all on function public.app_legacy_triage(),public.app_assign_legacy(text,uuid,uuid,text),public.app_undo_legacy_assignment(uuid,text) from public,anon,authenticated;
grant execute on function public.app_legacy_triage(),public.app_assign_legacy(text,uuid,uuid,text),public.app_undo_legacy_assignment(uuid,text) to authenticated;
