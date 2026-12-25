-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- Disable entry point; retain relationships and audit. No reinstatement of revoked access.
begin;
revoke all on function public.app_add_existing_group_member(uuid,uuid,text) from public,anon,authenticated;
commit;
