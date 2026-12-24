-- Assumptions: inferred baseline columns; 13 public tables; postgres owner; Supabase auth.uid()/auth.users.
-- trips.group_id is scalar UUID; no photo uploader column; wish_places.found_by is member UUID.
-- Existing policies retained but bounded by restrictive guards; unknown exposed views/RPCs require dump review.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
begin read only;
select count(*) as public_tables, count(*) filter(where rowsecurity) as rls_tables from pg_catalog.pg_tables where schemaname='public';
select tablename,rowsecurity,
 has_table_privilege('anon',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') as anon_any_privilege,
 has_any_column_privilege('anon',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,REFERENCES') as anon_any_column,
 (select count(*) from pg_catalog.pg_policies p where p.schemaname=t.schemaname and p.tablename=t.tablename and p.policyname like 'hotfix_guard_%') as guard_count
from pg_catalog.pg_tables t where schemaname='public' order by tablename;
select has_column_privilege('authenticated','public.trip_members','pin','SELECT') as pin_read,
 has_column_privilege('authenticated','public.trip_members','email','SELECT') as direct_email_read,
 has_column_privilege('authenticated','public.trip_members','role','UPDATE') as role_write;
-- All must be false. Inspect executable legacy SECURITY DEFINER functions and exposed views in schema dump.
select count(*) as unexpected_executable_definers from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(array['public.app_current_member_id()','public.app_is_active_member()','public.app_is_admin()','public.app_member_group_ids()','public.app_can_access_trip(uuid)','public.app_can_read_member(uuid)','public.app_list_members()','public.app_claim_member_by_verified_email()','public.app_admin_update_member(uuid,text,text,uuid)']) as a(signature) where p.oid=to_regprocedure(a.signature)) and has_function_privilege('authenticated',p.oid,'EXECUTE');
select count(*) as anon_executable_public_functions from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon',p.oid,'EXECUTE');
select count(*) as anon_accessible_public_sequences from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and case when c.relkind='S' then has_sequence_privilege('anon',c.oid,'USAGE,SELECT,UPDATE') else false end;
commit;
