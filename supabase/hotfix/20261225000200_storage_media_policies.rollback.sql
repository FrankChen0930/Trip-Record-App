-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
-- API OFF. Roll media back BEFORE public RLS rollback (helper dependency).
-- Preserve all 7 original policies. If the lockdown existed at application time,
-- restore it before removing replacement guards; no exposure window.
begin;
do $$ begin
 if exists(select 1 from app_hotfix_1_0.media_policy_restore where lockdown_present)
 and not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='trip_record_emergency_lockdown') then
  execute $q$create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon,authenticated
   using (bucket_id not in ('trip-covers','trip-photos')) with check (bucket_id not in ('trip-covers','trip-photos'))$q$;
 end if;
end $$;
drop policy if exists hotfix_media_anon_select on storage.objects;
drop policy if exists hotfix_media_anon_insert on storage.objects;
drop policy if exists hotfix_media_anon_update on storage.objects;
drop policy if exists hotfix_media_anon_delete on storage.objects;
drop policy if exists hotfix_media_authenticated_select on storage.objects;
drop policy if exists hotfix_media_authenticated_insert on storage.objects;
drop policy if exists hotfix_media_authenticated_update on storage.objects;
drop policy if exists hotfix_media_authenticated_delete on storage.objects;
drop policy if exists hotfix_media_allow_select on storage.objects;
drop policy if exists hotfix_media_allow_insert on storage.objects;
drop policy if exists hotfix_media_allow_update on storage.objects;
drop policy if exists hotfix_media_allow_delete on storage.objects;
drop trigger if exists hotfix_cover_reference on public.trips;
drop trigger if exists hotfix_photo_reference on public.trip_photos;
drop function public.app_check_cover_reference();
drop function public.app_check_photo_reference();
drop function public.app_storage_media_allowed(text,text,text,uuid,uuid);
drop table app_hotfix_1_0.media_policy_restore;
commit;
