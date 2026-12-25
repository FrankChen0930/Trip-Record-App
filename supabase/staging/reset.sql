-- STAGING ONLY. Requires CLI target/ref/denylist guard and interactive typed ref.
-- Discards application data, policies, functions and layer snapshots. Auth identities
-- and storage objects remain managed by Supabase, not removed by schema reset.
begin;
-- Relock first and preserve it throughout reset; seven legacy policies may remain.
drop policy if exists trip_record_emergency_lockdown on storage.objects;
create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id not in ('trip-covers','trip-photos')) with check(bucket_id not in ('trip-covers','trip-photos'));
-- Supabase: storage.objects is owned by supabase_storage_admin, so postgres cannot ALTER it.
-- RLS is already on there; still fail closed (error) if it is off and cannot be enabled.
do $$ begin
 if exists(select 1 from pg_catalog.pg_class where oid='storage.objects'::regclass and not relrowsecurity) then
  alter table storage.objects enable row level security;
 end if;
end $$;
update storage.buckets set public=false where id in ('trip-covers','trip-photos');
-- Remove media policies/helpers before public CASCADE changes their dependencies.
-- Storage metadata is reset to A by the next init; object bytes are operator-managed.
do $$ declare p record; begin
 for p in select policyname from pg_policies where schemaname='storage' and tablename='objects'
 and policyname in ('phase1_media_pending',
 'hotfix_media_anon_select','hotfix_media_anon_insert','hotfix_media_anon_update','hotfix_media_anon_delete',
 'hotfix_media_authenticated_select','hotfix_media_authenticated_insert','hotfix_media_authenticated_update','hotfix_media_authenticated_delete',
 'hotfix_media_allow_select','hotfix_media_allow_insert','hotfix_media_allow_update','hotfix_media_allow_delete') loop
 execute format('drop policy %I on storage.objects',p.policyname); end loop;
end $$;
drop schema if exists app_import cascade;
drop schema if exists app_pretrip cascade;
drop schema if exists app_phase1 cascade;
drop schema if exists app_hotfix_1_0 cascade;
drop schema if exists app_hotfix_realtime_1_0 cascade;
drop schema if exists app_hotfix_realtime_urgent cascade;
drop schema public cascade;
-- C's NOLOGIN ledger writer outlives schema drops unless explicitly removed.
-- Revoke only this staging-owned role's remaining auth and membership grants.
do $$ begin
 if exists(select 1 from pg_roles where rolname='app_import_adapter') then
  revoke execute on function auth.uid() from app_import_adapter;
  revoke usage on schema auth from app_import_adapter;
  drop role app_import_adapter;
 end if;
 if exists(select 1 from pg_roles where rolname='app_import_writer') then
  revoke usage on schema auth from app_import_writer;
  revoke authenticated from app_import_writer;
  drop role app_import_writer;
 end if;
end $$;
create schema public authorization postgres;
grant usage on schema public to anon,authenticated,service_role;
commit;
