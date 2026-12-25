-- Stop the corrected writers; never return to the versions that could delete notes or misprice.
begin;
revoke all on function public.app_import_apply(uuid,jsonb),public.app_import_undo(uuid,uuid),public.app_preferences_write(uuid,integer,jsonb,text[],integer) from public,anon,authenticated;
commit;
