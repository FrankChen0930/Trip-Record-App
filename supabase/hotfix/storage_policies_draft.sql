-- HISTORICAL R3 DRAFT: superseded for deployment by 20261225000200_storage_media_policies.sql.
-- Retained unchanged below for regression tests; do not newly apply this draft in production.
-- Assumptions: inferred baseline columns; 13 public tables; postgres owner; Supabase auth.uid()/auth.users.
-- trips.group_id is scalar UUID; no photo uploader column; wish_places.found_by is member UUID.
-- Existing policies retained but bounded by restrictive guards; unknown exposed views/RPCs require dump review.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
-- DRAFT ONLY: inspect storage policy inventory and bucket public flag first.
-- Existing permissive write policies must be bounded; reads/public bucket config stay as configured.
begin;
drop policy if exists hotfix_cover_insert on storage.objects;
create policy hotfix_cover_insert on storage.objects for insert to authenticated with check (bucket_id='trip-covers' and (case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end));
drop policy if exists hotfix_cover_update on storage.objects;
create policy hotfix_cover_update on storage.objects for update to authenticated using (bucket_id='trip-covers' and ((public.app_is_admin() or ((case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end) and owner=auth.uid())))) with check (bucket_id='trip-covers' and ((public.app_is_admin() or ((case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end) and owner=auth.uid()))));
drop policy if exists hotfix_cover_delete on storage.objects;
create policy hotfix_cover_delete on storage.objects for delete to authenticated using (bucket_id='trip-covers' and ((public.app_is_admin() or ((case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end) and owner=auth.uid()))));
drop policy if exists hotfix_cover_guard_authenticated_insert on storage.objects;
create policy hotfix_cover_guard_authenticated_insert on storage.objects as restrictive for insert to authenticated with check (bucket_id <> 'trip-covers' or (case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end));
drop policy if exists hotfix_cover_guard_authenticated_update on storage.objects;
create policy hotfix_cover_guard_authenticated_update on storage.objects as restrictive for update to authenticated using (bucket_id <> 'trip-covers' or ((public.app_is_admin() or ((case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end) and owner=auth.uid())))) with check (bucket_id <> 'trip-covers' or ((public.app_is_admin() or ((case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end) and owner=auth.uid()))));
drop policy if exists hotfix_cover_guard_authenticated_delete on storage.objects;
create policy hotfix_cover_guard_authenticated_delete on storage.objects as restrictive for delete to authenticated using (bucket_id <> 'trip-covers' or ((public.app_is_admin() or ((case when name ~ '^covers/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+$' then public.app_can_access_trip(split_part(name,'/',2)::uuid) else false end) and owner=auth.uid()))));
drop policy if exists hotfix_cover_guard_anon_insert on storage.objects;
create policy hotfix_cover_guard_anon_insert on storage.objects as restrictive for insert to anon with check (bucket_id <> 'trip-covers');
drop policy if exists hotfix_cover_guard_anon_update on storage.objects;
create policy hotfix_cover_guard_anon_update on storage.objects as restrictive for update to anon using (bucket_id <> 'trip-covers') with check (bucket_id <> 'trip-covers');
drop policy if exists hotfix_cover_guard_anon_delete on storage.objects;
create policy hotfix_cover_guard_anon_delete on storage.objects as restrictive for delete to anon using (bucket_id <> 'trip-covers');
-- No SELECT/public bucket change: public covers remain anonymously readable.
commit;
