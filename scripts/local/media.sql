-- LOCAL ONLY: preserve all existing production-shaped lockdown policies.
-- Legacy permissive policies also match new buckets, so explicitly fence the local S3 bucket.
create policy trip_record_local_media_private on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id <> 'trip-photos-local') with check(bucket_id <> 'trip-photos-local');
create schema if not exists app_local;
revoke all on schema app_local from public,anon,authenticated;
-- LOCAL ONLY, installed exclusively by guarded scripts/local, never in upgrade manifest.
-- S3 service key bypasses Storage RLS; all signing therefore requires caller RPC qualification.
do $install$ begin
if to_regclass('public.actual_visits') is not null then
 execute $ddl$create table app_local.photo_uploads(path text primary key,trip_id uuid not null references public.trips(id),member_id uuid not null references public.trip_members(id),day integer not null)$ddl$;
 execute $ddl$create function public.app_local_reserve_photo(p_trip uuid,p_day integer,p_key text) returns void language plpgsql security definer set search_path='' as $fn$ begin
 perform app_phase1.require_operations();perform 1 from public.trips where id=p_trip for share;
 perform app_phase1.require_operations();
 if not coalesce(public.app_trip_content_writable(p_trip,'trip_photos','INSERT'),false) then raise exception 'PHOTO_FORBIDDEN' using errcode='42501'; end if;
 if p_day is null or p_day not between 0 and 99 or p_key is null or p_key !~ ('^trips/'||p_trip||'/day'||p_day||'/'||public.app_current_member_id()||'_[0-9a-f-]{36}\.(webp|png|jpg|jpeg|gif|mp4|mov)$') then raise exception 'INVALID_LOCAL_PATH' using errcode='23514'; end if;
 insert into app_local.photo_uploads values(p_key,p_trip,public.app_current_member_id(),p_day);
 end $fn$ $ddl$;
 execute 'revoke all on function public.app_local_reserve_photo(uuid,integer,text) from public,anon';
 execute 'grant execute on function public.app_local_reserve_photo(uuid,integer,text) to authenticated';
 execute $ddl$create function app_local.photo_guard() returns trigger language plpgsql security definer set search_path='' as $fn$ begin
 if current_setting('role',true)='authenticated' and new.is_storage then
 if not exists(select 1 from app_local.photo_uploads where path=new.storage_path and trip_id=new.trip_id and day=new.day and member_id=public.app_current_member_id()) then raise exception 'LOCAL_UPLOAD_NOT_RESERVED' using errcode='42501'; end if;
 end if;return new;end $fn$ $ddl$;
 execute 'create trigger local_photo_path before insert on public.trip_photos for each row execute function app_local.photo_guard()';
end if;
end $install$;
