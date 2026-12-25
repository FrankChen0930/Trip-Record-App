-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
begin;
revoke all on function public.app_storage_usage_rows() from public,anon,authenticated;
commit;
