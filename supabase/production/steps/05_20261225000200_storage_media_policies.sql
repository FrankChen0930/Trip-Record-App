-- Production copy. Source: supabase/hotfix/20261225000200_storage_media_policies.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
-- R5-1: reference integrity triggers must accompany the reference-based read ACL.
-- Legacy references stay readable/unchanged; new member covers bind to their trip,
-- and members cannot create or retarget Storage photo references.
-- OWNER-ONLY, API OFF. Requires 20261225000100_hotfix_rls.sql first.
-- Run INSIDE the owner switch-over transaction in STORAGE_MEDIA_SWITCHOVER.md.
-- Apply -> verify all caller roles (candidate checks in a rolled-back savepoint)
-- -> only owner drops trip_record_emergency_lockdown -> final checks -> COMMIT.
-- Any failed check: ROLLBACK. This file NEVER drops/alters the emergency lockdown.
-- Exact legacy names/definitions are recorded in the verified baseline.
-- Initial install requires the exact eight-policy production fingerprint.
-- Reapplication accepts the exact hotfix set plus seven legacy policies, with or
-- without lockdown; no unknown or modified policies are silently accepted.
-- Owner override: change ONLY this boolean to true after reviewing DRIFT and
-- recording the inventory/differences privately. Default refuses unknown policies.
do $fingerprint$
declare owner_override_drift boolean := false; differing_names text;
begin
 if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects'
  and policyname='hotfix_media_authenticated_select') then
 with expected_raw(policyname,permissive,roles,cmd,qual,with_check) as (values
 ('Public Delete/Update Covers','PERMISSIVE',array['public']::name[],'ALL','(bucket_id = ''trip-covers''::text)',NULL),
 ('Public Insert Covers','PERMISSIVE',array['public']::name[],'INSERT',NULL,'(bucket_id = ''trip-covers''::text)'),
 ('Public Read Covers','PERMISSIVE',array['public']::name[],'SELECT','(bucket_id = ''trip-covers''::text)',NULL),
 ('all 156oi09_0','PERMISSIVE',array['public']::name[],'SELECT','true',NULL),
 ('all 156oi09_1','PERMISSIVE',array['public']::name[],'INSERT',NULL,'true'),
 ('all 156oi09_2','PERMISSIVE',array['public']::name[],'UPDATE','true',NULL),
 ('all 156oi09_3','PERMISSIVE',array['public']::name[],'DELETE','true',NULL),
 ('trip_record_emergency_lockdown','RESTRICTIVE',array['anon','authenticated']::name[],'ALL','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))')), expected as (
 select * from expected_raw
), actual as (
 select policyname,permissive,roles,cmd,qual,with_check from pg_catalog.pg_policies
 where schemaname='storage' and tablename='objects'
), differences as (
 select coalesce(e.policyname,a.policyname) as policyname
 from expected e full join actual a using(policyname)
 where e.policyname is null or a.policyname is null
 or row(e.permissive,e.roles,e.cmd,regexp_replace(replace(lower(btrim(coalesce(e.qual,'<null>'))),'::text',''),'\s+',' ','g'),regexp_replace(replace(lower(btrim(coalesce(e.with_check,'<null>'))),'::text',''),'\s+',' ','g'))
 is distinct from row(a.permissive,a.roles,a.cmd,regexp_replace(replace(lower(btrim(coalesce(a.qual,'<null>'))),'::text',''),'\s+',' ','g'),regexp_replace(replace(lower(btrim(coalesce(a.with_check,'<null>'))),'::text',''),'\s+',' ','g'))
)
select string_agg(policyname, ', ' order by policyname) into differing_names from differences;
 else
 with expected_raw(policyname,permissive,roles,cmd,qual,with_check) as (values
 ('Public Delete/Update Covers','PERMISSIVE',array['public']::name[],'ALL','(bucket_id = ''trip-covers''::text)',NULL),
 ('Public Insert Covers','PERMISSIVE',array['public']::name[],'INSERT',NULL,'(bucket_id = ''trip-covers''::text)'),
 ('Public Read Covers','PERMISSIVE',array['public']::name[],'SELECT','(bucket_id = ''trip-covers''::text)',NULL),
 ('all 156oi09_0','PERMISSIVE',array['public']::name[],'SELECT','true',NULL),
 ('all 156oi09_1','PERMISSIVE',array['public']::name[],'INSERT',NULL,'true'),
 ('all 156oi09_2','PERMISSIVE',array['public']::name[],'UPDATE','true',NULL),
 ('all 156oi09_3','PERMISSIVE',array['public']::name[],'DELETE','true',NULL),
 ('trip_record_emergency_lockdown','RESTRICTIVE',array['anon','authenticated']::name[],'ALL','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))'),
 ('hotfix_media_anon_select','RESTRICTIVE',array['anon']::name[],'SELECT','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))',NULL),
 ('hotfix_media_anon_insert','RESTRICTIVE',array['anon']::name[],'INSERT',NULL,'(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))'),
 ('hotfix_media_anon_update','RESTRICTIVE',array['anon']::name[],'UPDATE','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))'),
 ('hotfix_media_anon_delete','RESTRICTIVE',array['anon']::name[],'DELETE','(bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text]))',NULL),
 ('hotfix_media_authenticated_select','RESTRICTIVE',array['authenticated']::name[],'SELECT','((bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text])) OR app_storage_media_allowed(bucket_id, name, ''select''::text, owner))',NULL),
 ('hotfix_media_authenticated_insert','RESTRICTIVE',array['authenticated']::name[],'INSERT',NULL,'((bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text])) OR app_storage_media_allowed(bucket_id, name, ''insert''::text, owner))'),
 ('hotfix_media_authenticated_update','RESTRICTIVE',array['authenticated']::name[],'UPDATE','((bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text])) OR app_storage_media_allowed(bucket_id, name, ''update''::text, owner))','app_storage_media_allowed(bucket_id, name, ''update''::text, owner, id)'),
 ('hotfix_media_authenticated_delete','RESTRICTIVE',array['authenticated']::name[],'DELETE','((bucket_id <> ALL (ARRAY[''trip-covers''::text, ''trip-photos''::text])) OR app_storage_media_allowed(bucket_id, name, ''delete''::text, owner))',NULL),
 ('hotfix_media_allow_select','PERMISSIVE',array['authenticated']::name[],'SELECT','(bucket_id = ANY (ARRAY[''trip-covers''::text, ''trip-photos''::text]))',NULL),
 ('hotfix_media_allow_insert','PERMISSIVE',array['authenticated']::name[],'INSERT',NULL,'(bucket_id = ANY (ARRAY[''trip-covers''::text, ''trip-photos''::text]))'),
 ('hotfix_media_allow_update','PERMISSIVE',array['authenticated']::name[],'UPDATE','(bucket_id = ANY (ARRAY[''trip-covers''::text, ''trip-photos''::text]))','(bucket_id = ANY (ARRAY[''trip-covers''::text, ''trip-photos''::text]))'),
 ('hotfix_media_allow_delete','PERMISSIVE',array['authenticated']::name[],'DELETE','(bucket_id = ANY (ARRAY[''trip-covers''::text, ''trip-photos''::text]))',NULL)), expected as (
 select * from expected_raw where policyname <> 'trip_record_emergency_lockdown' or exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='trip_record_emergency_lockdown')
), actual as (
 select policyname,permissive,roles,cmd,qual,with_check from pg_catalog.pg_policies
 where schemaname='storage' and tablename='objects'
), differences as (
 select coalesce(e.policyname,a.policyname) as policyname
 from expected e full join actual a using(policyname)
 where e.policyname is null or a.policyname is null
 or row(e.permissive,e.roles,e.cmd,regexp_replace(replace(lower(btrim(coalesce(e.qual,'<null>'))),'::text',''),'\s+',' ','g'),regexp_replace(replace(lower(btrim(coalesce(e.with_check,'<null>'))),'::text',''),'\s+',' ','g'))
 is distinct from row(a.permissive,a.roles,a.cmd,regexp_replace(replace(lower(btrim(coalesce(a.qual,'<null>'))),'::text',''),'\s+',' ','g'),regexp_replace(replace(lower(btrim(coalesce(a.with_check,'<null>'))),'::text',''),'\s+',' ','g'))
)
select string_agg(policyname, ', ' order by policyname) into differing_names from differences;
 end if;
 if differing_names is not null and not owner_override_drift then
  raise exception 'STORAGE_POLICY_DRIFT: %', differing_names;
 end if;
 raise notice 'Storage fingerprint: %', case when differing_names is null then 'MATCH' else 'DRIFT: ' || differing_names end;
end $fingerprint$;
create schema if not exists app_hotfix_1_0;
create table if not exists app_hotfix_1_0.media_policy_restore(lockdown_present boolean not null);
revoke all on app_hotfix_1_0.media_policy_restore from public,anon,authenticated;
insert into app_hotfix_1_0.media_policy_restore
 select exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='trip_record_emergency_lockdown')
 where not exists(select 1 from app_hotfix_1_0.media_policy_restore);

-- BEFORE triggers can compare OLD; RLS WITH CHECK alone cannot preserve legacy
-- references while prohibiting creation/retargeting. No role-name bypass.
create or replace function public.app_check_cover_reference()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if new.cover_url is null then return new; end if;
 if tg_op='UPDATE' then
  if new.cover_url is not distinct from old.cover_url then return new; end if;
 end if;
 if public.app_is_admin() then return new; end if;
 if new.id is not null and new.cover_url ~ (
  '^covers/' || new.id::text || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}[.](jpg|jpeg|png|webp|gif)$'
 ) then return new; end if;
 raise exception using errcode='42501', message='HOTFIX_COVER_REFERENCE_INVALID';
end $$;
alter function public.app_check_cover_reference() owner to postgres;
revoke all on function public.app_check_cover_reference() from public,anon,authenticated;
drop trigger if exists hotfix_cover_reference on public.trips;
create trigger hotfix_cover_reference before insert or update on public.trips
 for each row execute function public.app_check_cover_reference();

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
 if tg_op='UPDATE' then
  if new.url is not distinct from old.url then return new; end if;
 end if;
 if public.app_is_admin() then return new; end if;
 -- The read helper recognizes Storage object URLs on any host (including legacy
 -- custom hosts), so reject all such aliases, not only *.supabase.co hosts.
 -- Bare object names are also read aliases. Empty/NULL url remains valid for R2
 -- rows; storage_path is bounded above before the URL/admin early returns.
 if (new.url <> '' and new.url !~* '^https?://') or
    new.url ~* '^https?://[^/]+/storage/' then
  raise exception using errcode='42501', message='HOTFIX_PHOTO_STORAGE_REFERENCE_FORBIDDEN';
 end if;
 return new;
end $$;
alter function public.app_check_photo_reference() owner to postgres;
revoke all on function public.app_check_photo_reference() from public,anon,authenticated;
drop trigger if exists hotfix_photo_reference on public.trip_photos;
create trigger hotfix_photo_reference before insert or update on public.trip_photos
 for each row execute function public.app_check_photo_reference();

-- Boolean only; bypasses app-table RLS to avoid recursion, then enforces the exact
-- trip SELECT membership predicate. Never exposes paths, trip rows or owner data.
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
  if public.app_is_admin() then return true; end if;
  for reference in
   select t.cover_url from public.trips t
    where p_bucket='trip-covers' and t.group_id=any(select public.app_member_group_ids())
   union all
   select p.url from public.trip_photos p join public.trips t on t.id=p.trip_id
    where p_bucket='trip-photos' and t.group_id=any(select public.app_member_group_ids())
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
 if p_bucket='trip-photos' then return p_command='delete' and public.app_is_admin(); end if;
 if p_bucket<>'trip-covers' then return false; end if;
 if p_command in ('update','delete') and public.app_is_admin() then return true; end if;
 if p_name !~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then return false; end if;
 trip_id:=split_part(p_name,'/',2)::uuid;
 return public.app_can_access_trip(trip_id) and
  (p_command='insert' or (p_command in ('update','delete') and p_owner=auth.uid()));
end $$;
alter function public.app_storage_media_allowed(text,text,text,uuid,uuid) owner to postgres;
revoke all on function public.app_storage_media_allowed(text,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.app_storage_media_allowed(text,text,text,uuid,uuid) to authenticated;

drop policy if exists hotfix_media_anon_select on storage.objects;
create policy hotfix_media_anon_select on storage.objects as restrictive for select to anon using (bucket_id not in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_anon_insert on storage.objects;
create policy hotfix_media_anon_insert on storage.objects as restrictive for insert to anon with check (bucket_id not in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_anon_update on storage.objects;
create policy hotfix_media_anon_update on storage.objects as restrictive for update to anon using (bucket_id not in ('trip-covers','trip-photos')) with check (bucket_id not in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_anon_delete on storage.objects;
create policy hotfix_media_anon_delete on storage.objects as restrictive for delete to anon using (bucket_id not in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_authenticated_select on storage.objects;
create policy hotfix_media_authenticated_select on storage.objects as restrictive for select to authenticated using (bucket_id not in ('trip-covers','trip-photos') or public.app_storage_media_allowed(bucket_id,name,'select',owner::uuid));
drop policy if exists hotfix_media_authenticated_insert on storage.objects;
create policy hotfix_media_authenticated_insert on storage.objects as restrictive for insert to authenticated with check (bucket_id not in ('trip-covers','trip-photos') or public.app_storage_media_allowed(bucket_id,name,'insert',owner::uuid));
drop policy if exists hotfix_media_authenticated_update on storage.objects;
create policy hotfix_media_authenticated_update on storage.objects as restrictive for update to authenticated using (bucket_id not in ('trip-covers','trip-photos') or public.app_storage_media_allowed(bucket_id,name,'update',owner::uuid)) with check (public.app_storage_media_allowed(bucket_id,name,'update',owner::uuid,id));
drop policy if exists hotfix_media_authenticated_delete on storage.objects;
create policy hotfix_media_authenticated_delete on storage.objects as restrictive for delete to authenticated using (bucket_id not in ('trip-covers','trip-photos') or public.app_storage_media_allowed(bucket_id,name,'delete',owner::uuid));
drop policy if exists hotfix_media_allow_select on storage.objects;
create policy hotfix_media_allow_select on storage.objects for select to authenticated using (bucket_id in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_allow_insert on storage.objects;
create policy hotfix_media_allow_insert on storage.objects for insert to authenticated with check (bucket_id in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_allow_update on storage.objects;
create policy hotfix_media_allow_update on storage.objects for update to authenticated using (bucket_id in ('trip-covers','trip-photos')) with check (bucket_id in ('trip-covers','trip-photos'));
drop policy if exists hotfix_media_allow_delete on storage.objects;
create policy hotfix_media_allow_delete on storage.objects for delete to authenticated using (bucket_id in ('trip-covers','trip-photos'));
