-- A09: local Storage metadata only; R2/unmatched objects remain unknown.
begin;
create schema if not exists app_usage;
revoke all on schema app_usage from public,anon,authenticated;
create or replace function app_usage.bytes(p_metadata jsonb) returns bigint
language sql immutable set search_path='' as $$
 select case when p_metadata->>'size' ~ '^[0-9]{1,16}$' then
 case when (p_metadata->>'size')::numeric<=9007199254740991 then (p_metadata->>'size')::bigint end end
$$;
revoke all on function app_usage.bytes(jsonb) from public,anon,authenticated;
create or replace function public.app_storage_usage_rows() returns jsonb
language plpgsql security definer set search_path='' as $$
declare p record; result jsonb:='[]'; row jsonb; original jsonb; thumbnail jsonb; thumb text; uploader uuid; begin
 perform app_phase1.require_operations();
 if not coalesce(public.app_is_admin(),false) then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 perform app_phase1.audit('usage.read','platform',null);
 for p in select photo.*,t.group_id from public.trip_photos photo join public.trips t on t.id=photo.trip_id order by photo.id loop
  original:=null;thumbnail:=null;uploader:=null;
  row:=jsonb_build_object('id',p.id,'tripId',p.trip_id,'groupId',p.group_id,'isStorage',p.is_storage,'storagePath',p.storage_path,'sizeBytes',null,'thumbnailBytes',null,'uploaderMemberId',null);
  if p.is_storage and p.storage_path is not null then
   if to_regclass('storage.objects') is not null then
    execute 'select to_jsonb(o) from storage.objects o where bucket_id=''trip-photos-local'' and name=$1' into original using p.storage_path;
    -- Only derive the same thumbnail key as the app, never enumerate other paths.
    if original is not null then
     thumb:=regexp_replace(p.storage_path,'\.[^/.]+$','')||'_thumb.webp';
     if p.storage_path !~* '\.(mp4|mov)$' then
      execute 'select to_jsonb(o) from storage.objects o where bucket_id=''trip-photos-local'' and name=$1' into thumbnail using thumb;
     end if;
     row:=row||jsonb_build_object('sizeBytes',app_usage.bytes(original->'metadata'),'thumbnailPath',case when thumbnail is not null then thumb end,'thumbnailBytes',app_usage.bytes(thumbnail->'metadata'));
    end if;
   end if;
   if to_regclass('app_local.photo_uploads') is not null then
    execute 'select member_id from app_local.photo_uploads where path=$1 and trip_id=$2 and day=$3' into uploader using p.storage_path,p.trip_id,p.day;
    row:=row||jsonb_build_object('uploaderMemberId',uploader);
   end if;
  end if;
  result:=result||jsonb_build_array(row);
 end loop;
 return result;
end $$;
revoke all on function public.app_storage_usage_rows() from public,anon,authenticated;
grant execute on function public.app_storage_usage_rows() to authenticated;
commit;
