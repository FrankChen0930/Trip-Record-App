-- Production copy. Source: supabase/phase1/20261226000500_add_existing_member.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- Local only. Requires hotfix then 20261226000100. No implicit role promotion.

create or replace function app_phase1.require_operations() returns void language plpgsql security definer set search_path='' as $$ begin
 if not exists(select 1 from app_phase1.state where active) or exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock') then raise exception 'MAINTENANCE_LOCKED' using errcode='42501'; end if;
end $$;
revoke all on function app_phase1.require_operations() from public,anon,authenticated;
create or replace function public.app_add_existing_group_member(p_group uuid,p_member uuid,p_role text default 'member') returns boolean language plpgsql security definer set search_path='' as $$
declare inserted integer; begin
 perform app_phase1.require_operations();
 -- Same lock order as role appointment; recheck authority after lock.
 lock table public.trip_members in share row exclusive mode;
 lock table public.group_members in share row exclusive mode;
 if not app_phase1.group_admin(p_group) then raise exception 'GROUP_ADMIN_REQUIRED' using errcode='42501'; end if;
 if p_role is distinct from 'member' then raise exception 'ROLE_FORBIDDEN' using errcode='42501'; end if;
 if p_member=public.app_current_member_id() then raise exception 'SELF_CHANGE_FORBIDDEN' using errcode='42501'; end if;
 -- Target ID must already be visible; no global directory discovery for admins.
 if not exists(select 1 from public.trip_members where id=p_member and status='active' and user_id is not null) or not (public.app_is_admin() or public.app_can_read_member(p_member)) then raise exception 'TARGET_INVALID' using errcode='42501'; end if;
 insert into public.group_members(group_id,member_id,role) values(p_group,p_member,'member') on conflict(group_id,member_id) do nothing;
 get diagnostics inserted=row_count;
 if inserted>0 then
  insert into public.audit_logs(actor_member_id,action,target_type,target_id,metadata) values(public.app_current_member_id(),'group.member_added','group',p_group,jsonb_build_object('memberId',p_member,'role','member'));
 end if;
 return inserted>0;
end $$;
revoke all on function public.app_add_existing_group_member(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.app_add_existing_group_member(uuid,uuid,text) to authenticated;
