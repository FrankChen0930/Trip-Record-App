-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- Unknown-provenance records remain inaccessible to group admins; rollback grants no access.
-- Retain assignment history and data. Explicit Owner undo uses compare-and-set before disabling RPCs.
begin;
revoke all on function public.app_legacy_triage(),public.app_assign_legacy(text,uuid,uuid,text),public.app_undo_legacy_assignment(uuid,text) from public,anon,authenticated;
commit;
