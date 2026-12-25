-- Disable new writes without discarding ordered routes or changing legacy ACLs.
begin;
revoke all on function public.app_save_transport(uuid,uuid,integer,jsonb) from public,anon,authenticated;
commit;
