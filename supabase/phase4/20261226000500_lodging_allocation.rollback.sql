-- Stop B11 writes; retain allocation data and validation for a safe re-enable.
begin;
revoke all on function public.app_save_lodging(uuid,integer,jsonb,uuid[],jsonb) from public,anon,authenticated;
commit;
