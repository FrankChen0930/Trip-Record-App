-- Disable access; retain private records for safe reapplication.
begin;
update app_preferences.state set enabled=false;
revoke all on function public.app_preferences_read(uuid),public.app_preferences_shared(uuid),public.app_preferences_write(uuid,integer,jsonb,text[],integer) from public,anon,authenticated;
commit;
