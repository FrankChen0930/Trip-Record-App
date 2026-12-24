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
drop function public.app_check_cover_reference();
-- Restore core R6-1 path protection; only the media URL rule is rolled back.
create or replace function public.app_check_photo_reference()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 -- R6-1: WITH CHECK cannot compare OLD. Preserve legacy paths only when the
 -- media identity is unchanged; changing is_storage or trip_id must revalidate.
 if tg_op='INSERT' then
  if new.storage_path is not null and not (
   new.storage_path like 'trips/' || new.trip_id::text || '/%' or
   (new.is_storage is false and new.storage_path ~* '^https?://')
  ) then
   raise exception using errcode='42501', message='HOTFIX_PHOTO_PATH_INVALID';
  end if;
 elsif new.storage_path is distinct from old.storage_path or
       new.is_storage is distinct from old.is_storage or new.trip_id is distinct from old.trip_id then
  if new.storage_path is not null and not (
   new.storage_path like 'trips/' || new.trip_id::text || '/%' or
   (new.is_storage is false and new.storage_path ~* '^https?://')
  ) then
   raise exception using errcode='42501', message='HOTFIX_PHOTO_PATH_INVALID';
  end if;
 end if;
 return new;
end $$;
alter function public.app_check_photo_reference() owner to postgres;
revoke all on function public.app_check_photo_reference() from public,anon,authenticated;

drop function public.app_storage_media_allowed(text,text,text,uuid,uuid);
drop table app_hotfix_1_0.media_policy_restore;
commit;
