-- OWNER DRAFT. Recreates pre-cleanup state, NOT pre-hotfix state.
-- Safe only while all hotfix restrictive policies exist; guard verifies exact set.
-- This restores legacy client access to non-media buckets; review inventory first.
begin;
-- Owner override: change ONLY this boolean to true after reviewing DRIFT and
-- recording the inventory/differences privately. Default refuses unknown policies.
do $fingerprint$
declare owner_override_drift boolean := false; differing_names text;
begin
 with expected_raw(policyname,permissive,roles,cmd,qual,with_check) as (values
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
 if differing_names is not null and not owner_override_drift then
  raise exception 'STORAGE_POLICY_DRIFT: %', differing_names;
 end if;
 raise notice 'Storage fingerprint: %', case when differing_names is null then 'MATCH' else 'DRIFT: ' || differing_names end;
end $fingerprint$;
create policy "Public Delete/Update Covers" on storage.objects as permissive for all to public using (bucket_id = 'trip-covers'::text);
create policy "Public Insert Covers" on storage.objects as permissive for insert to public with check (bucket_id = 'trip-covers'::text);
create policy "Public Read Covers" on storage.objects as permissive for select to public using (bucket_id = 'trip-covers'::text);
create policy "all 156oi09_0" on storage.objects as permissive for select to public using (true);
create policy "all 156oi09_1" on storage.objects as permissive for insert to public with check (true);
create policy "all 156oi09_2" on storage.objects as permissive for update to public using (true);
create policy "all 156oi09_3" on storage.objects as permissive for delete to public using (true);
commit;
