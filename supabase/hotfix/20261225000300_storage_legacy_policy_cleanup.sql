-- OWNER DRAFT: optional later step AFTER verified media switch-over. API OFF.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING; re-verify at apply time.
-- One transaction; any error requires ROLLBACK. Never drop unknown policy names.
-- Expected: seven legacy + twelve hotfix policies; lockdown explicitly optional.
-- If lockdown is present, caller verification temporarily removes it within this
-- transaction and restores it before COMMIT. Other sessions retain the lockdown.
-- Set the seven app_hotfix.check_* session settings documented in the runbook first.
begin;
-- Owner override: change ONLY this boolean to true after reviewing DRIFT and
-- recording the inventory/differences privately. Default refuses unknown policies.
do $fingerprint$
declare owner_override_drift boolean := false; differing_names text;
begin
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
 if differing_names is not null and not owner_override_drift then
  raise exception 'STORAGE_POLICY_DRIFT: %', differing_names;
 end if;
 raise notice 'Storage fingerprint: %', case when differing_names is null then 'MATCH' else 'DRIFT: ' || differing_names end;
end $fingerprint$;
drop policy "Public Delete/Update Covers" on storage.objects;
drop policy "Public Insert Covers" on storage.objects;
drop policy "Public Read Covers" on storage.objects;
drop policy "all 156oi09_0" on storage.objects;
drop policy "all 156oi09_1" on storage.objects;
drop policy "all 156oi09_2" on storage.objects;
drop policy "all 156oi09_3" on storage.objects;

-- Assert caller roles using existing owner-selected objects; missing fixtures fail.
-- Four paths must identify existing media (own/other cover/photo). All role checks
-- use real RLS, never postgres-only visibility as proof of client authorization.
do $caller_checks$
declare
 member_uid text := current_setting('app_hotfix.check_member',true);
 admin_uid text := current_setting('app_hotfix.check_admin',true);
 unbound_uid text := current_setting('app_hotfix.check_unbound',true);
 own_cover text := current_setting('app_hotfix.check_own_cover',true);
 own_photo text := current_setting('app_hotfix.check_own_photo',true);
 other_cover text := current_setting('app_hotfix.check_other_cover',true);
 other_photo text := current_setting('app_hotfix.check_other_photo',true);
 had_lockdown boolean;
 expected_count bigint; actual_count bigint; matches bigint;
 saved_claims text := current_setting('request.jwt.claims',true);
 caller_uid text;
begin
 if nullif(member_uid,'') is null or nullif(admin_uid,'') is null or nullif(unbound_uid,'') is null
 or nullif(own_cover,'') is null or nullif(own_photo,'') is null
 or nullif(other_cover,'') is null or nullif(other_photo,'') is null then
  raise exception 'STORAGE_CALLER_FIXTURES_REQUIRED';
 end if;
 if member_uid=admin_uid or member_uid=unbound_uid or admin_uid=unbound_uid
 or own_cover=other_cover or own_photo=other_photo then
  raise exception 'STORAGE_CALLER_FIXTURES_MUST_DIFFER';
 end if;
 -- Reject invalid UUIDs before changing role.
 perform member_uid::uuid, admin_uid::uuid, unbound_uid::uuid;
 select count(*) into matches from storage.objects where
 (bucket_id='trip-covers' and name in (own_cover,other_cover)) or
 (bucket_id='trip-photos' and name in (own_photo,other_photo));
 if matches<>4 then raise exception 'STORAGE_CALLER_OBJECTS_REQUIRED'; end if;
 select count(*) into expected_count from storage.objects where bucket_id in ('trip-covers','trip-photos');
 select exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects'
  and policyname='trip_record_emergency_lockdown') into had_lockdown;
 if had_lockdown then execute 'drop policy trip_record_emergency_lockdown on storage.objects'; end if;
 execute 'set local role anon';
 perform set_config('request.jwt.claims','{"role":"anon"}',true);
 if exists(select 1 from storage.objects) then raise exception 'STORAGE_ANON_NOT_DENIED'; end if;
 execute 'reset role';
 foreach caller_uid in array array[unbound_uid,member_uid,admin_uid] loop
  perform set_config('request.jwt.claims',json_build_object('sub',caller_uid,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  if exists(select 1 from storage.objects where bucket_id not in ('trip-covers','trip-photos')) then
   raise exception 'STORAGE_NON_MEDIA_NOT_DENIED';
  end if;
  select count(*) into actual_count from storage.objects where bucket_id in ('trip-covers','trip-photos');
  if caller_uid=unbound_uid and actual_count<>0 then raise exception 'STORAGE_UNBOUND_NOT_DENIED'; end if;
  if caller_uid=admin_uid and actual_count<>expected_count then raise exception 'STORAGE_ADMIN_ACCESS_FAILED'; end if;
  if caller_uid=member_uid then
   select count(*) into matches from storage.objects where
    (bucket_id='trip-covers' and name=own_cover) or (bucket_id='trip-photos' and name=own_photo);
   if matches<>2 then raise exception 'STORAGE_MEMBER_OWN_ACCESS_FAILED'; end if;
   if exists(select 1 from storage.objects where
    (bucket_id='trip-covers' and name=other_cover) or (bucket_id='trip-photos' and name=other_photo)) then
    raise exception 'STORAGE_OTHER_GROUP_NOT_DENIED';
   end if;
  end if;
  execute 'reset role';
 end loop;
 perform set_config('request.jwt.claims',coalesce(saved_claims,''),true);
 if had_lockdown then
  execute $q$create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon,authenticated
   using(bucket_id not in ('trip-covers','trip-photos')) with check(bucket_id not in ('trip-covers','trip-photos'))$q$;
 end if;
end $caller_checks$;
-- Non-media buckets now have NO permissive objects policy: client CRUD denied by
-- default, including authenticated admin. Privileged database owner still bypasses RLS.
commit;
