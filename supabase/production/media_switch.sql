-- Phase 1 reviewed switch: references + current edit authority, no Owner bypass.
create or replace function public.app_storage_media_allowed(p_bucket text,p_name text,p_command text,p_owner uuid,p_object uuid default null)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare trip_id uuid; reference text; object_path text; path_bytes bytea; position integer; hex_pair text;
begin
 -- UPDATE checks see the original stored row. Prevent moving protected media into
 -- an unrelated (possibly public) bucket while leaving unrelated rows unaffected.
 if p_bucket not in ('trip-covers','trip-photos') then
  return p_command<>'update' or exists(select 1 from storage.objects o
   where o.id=p_object and o.bucket_id not in ('trip-covers','trip-photos'));
 end if;
 if not public.app_is_active_member() then return false; end if;
 if p_command='select' then

  for reference in
   select t.cover_url from public.trips t
    where p_bucket='trip-covers' and public.app_can_edit_trip(t.id)
   union all
   select p.url from public.trip_photos p join public.trips t on t.id=p.trip_id
    where p_bucket='trip-photos' and public.app_can_edit_trip(t.id)
  loop
   if reference=p_name or reference=p_bucket||'/'||p_name then return true; end if;
   if reference !~ ('^https?://[^/]+/storage/v1/object/(public|sign|authenticated)/'||p_bucket||'/') then continue; end if;
   object_path:=regexp_replace(split_part(reference,'?',1),
    '^https?://[^/]+/storage/v1/object/(public|sign|authenticated)/'||p_bucket||'/','');
   -- Decode URI bytes exactly like the SDK path parser; malformed URLs fail closed.
   -- Exact extracted path comparison prevents suffix or wildcard alias confusion.
   begin
    path_bytes:=''::bytea; position:=1;
    while position<=length(object_path) loop
     if substr(object_path,position,1)='%' then
      hex_pair:=substr(object_path,position+1,2);
      if hex_pair !~ '^[a-fA-F0-9]{2}$' then raise invalid_parameter_value; end if;
      path_bytes:=path_bytes||decode(hex_pair,'hex'); position:=position+3;
     else
      path_bytes:=path_bytes||convert_to(substr(object_path,position,1),'UTF8'); position:=position+1;
     end if;
    end loop;
    if convert_from(path_bytes,'UTF8')=p_name then return true; end if;
   exception when invalid_parameter_value or character_not_in_repertoire then continue;
   end;
  end loop;
  return false;
 end if;
 if p_bucket='trip-photos' then return false; end if;
 if p_bucket<>'trip-covers' then return false; end if;

 if p_name !~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then return false; end if;
 trip_id:=split_part(p_name,'/',2)::uuid;
 return public.app_trip_content_writable(trip_id,'trips',upper(p_command)) and
  (p_command='insert' or (p_command in ('update','delete') and p_owner=auth.uid()));
end $$;
alter function public.app_storage_media_allowed(text,text,text,uuid,uuid) owner to postgres;
revoke all on function public.app_storage_media_allowed(text,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.app_storage_media_allowed(text,text,text,uuid,uuid) to authenticated;


do $$ begin
 if not exists(select 1 from app_phase1.state where active) then raise exception 'PHASE1_REQUIRED'; end if;
 if not exists(select 1 from pg_class where oid='storage.objects'::regclass and relrowsecurity) then raise exception 'STORAGE_RLS_REQUIRED'; end if;
 if (select count(*) from storage.buckets where id in ('trip-covers','trip-photos') and not public)<>2 then raise exception 'PRIVATE_BUCKETS_REQUIRED'; end if;
 if (select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'hotfix_media_authenticated_%' and permissive='RESTRICTIVE')<>4 then raise exception 'MEDIA_GUARDS_REQUIRED'; end if;
end $$;
-- Leave all hotfix restrictive caller checks and anon fences in place.
drop policy if exists phase1_media_pending on storage.objects;
drop policy if exists trip_record_emergency_lockdown on storage.objects;
