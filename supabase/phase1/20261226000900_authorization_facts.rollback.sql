-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
begin;
revoke all on function public.app_trip_authorization_facts(uuid) from public,anon,authenticated;
commit;
