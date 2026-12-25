-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
begin;
insert into public.audit_logs(action,target_type,target_id,metadata)
 select 'maintenance.rollback_ended','trip',trip_id,jsonb_build_object('sessionId',id) from app_phase1.owner_maintenance where ended_at is null;
update app_phase1.owner_maintenance set ended_at=clock_timestamp() where ended_at is null;
revoke all on function public.app_begin_owner_maintenance(uuid,text,integer),public.app_owner_maintenance(uuid,text) from public,anon,authenticated;
-- Preserve sessions and audit; does not unlock the DB-wide maintenance fence.
commit;
