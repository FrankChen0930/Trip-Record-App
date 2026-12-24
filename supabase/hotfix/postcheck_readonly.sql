-- Assumptions: inferred baseline columns; 13 public tables; postgres owner; Supabase auth.uid()/auth.users.
-- trips.group_id is scalar UUID; no photo uploader column; wish_places.found_by is member UUID.
-- Existing policies retained but bounded by restrictive guards; unknown exposed views/RPCs require dump review.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
begin read only;
-- Object names/privilege metadata and aggregates only; no application data or function bodies.
select t.tablename,t.rowsecurity,c.relforcerowsecurity,
 (select count(*) from pg_catalog.pg_policies p where p.schemaname='public' and p.tablename=t.tablename) as policy_count,
 (select count(*) from pg_catalog.pg_policies p where p.schemaname='public' and p.tablename=t.tablename and p.policyname like 'hotfix_guard_%') as guard_count
from pg_catalog.pg_tables t join pg_catalog.pg_class c on c.oid=format('public.%I',t.tablename)::regclass
where t.schemaname='public' order by t.tablename;
-- Effective anon/authenticated privileges; PUBLIC has ACL grantee 0 rather than a role OID.
select c.relname as table_name,r.role,p.privilege,
 case when r.role='PUBLIC' then exists(select 1 from pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a where a.grantee=0 and a.privilege_type=p.privilege)
 else has_table_privilege(r.role,c.oid,p.privilege) end as granted
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
cross join (values ('anon'),('authenticated'),('PUBLIC')) r(role)
cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(privilege)
where n.nspname='public' and c.relkind='r' order by c.relname,r.role,p.privilege;
select c.relname as table_name,a.attname as column_name,r.role,p.privilege,
 case when r.role='PUBLIC' then exists(select 1 from pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner)) || coalesce(a.attacl,'{}'::aclitem[])) x where x.grantee=0 and x.privilege_type=p.privilege)
 else has_column_privilege(r.role,c.oid,a.attnum,p.privilege) end as granted
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
cross join (values ('anon'),('authenticated'),('PUBLIC')) r(role)
cross join (values ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(privilege)
where n.nspname='public' and c.relkind='r' order by c.relname,a.attname,r.role,p.privilege;
select c.relname as sequence_name,r.role,p.privilege,
 case when r.role='PUBLIC' then exists(select 1 from pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('S',c.relowner))) a where a.grantee=0 and a.privilege_type=p.privilege)
 else has_sequence_privilege(r.role,c.oid,p.privilege) end as granted
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
cross join (values ('anon'),('authenticated'),('PUBLIC')) r(role)
cross join (values ('USAGE'),('SELECT'),('UPDATE')) p(privilege)
where n.nspname='public' and c.relkind='S' order by c.relname,r.role,p.privilege;
select p.proname as function_name,pg_catalog.pg_get_function_identity_arguments(p.oid) as arguments,r.role,
 case when r.role='PUBLIC' then exists(select 1 from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE')
 else has_function_privilege(r.role,p.oid,'EXECUTE') end as execute_granted
from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
cross join (values ('anon'),('authenticated'),('PUBLIC')) r(role)
where n.nspname='public' order by p.proname,arguments,r.role;
select has_column_privilege('authenticated','public.trip_members','pin','SELECT') as pin_read,
 has_column_privilege('authenticated','public.trip_members','email','SELECT') as direct_email_read,
 has_column_privilege('authenticated','public.trip_members','role','UPDATE') as role_write;
select count(*) as unexpected_executable_definers from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(array['public.app_current_member_id()','public.app_is_active_member()','public.app_is_admin()','public.app_member_group_ids()','public.app_can_access_trip(uuid)','public.app_can_read_member(uuid)','public.app_list_members()','public.app_claim_member_by_verified_email()','public.app_admin_update_member(uuid,text,text,uuid)','public.app_photo_object_shared(uuid)']) as a(signature) where p.oid=to_regprocedure(a.signature)) and has_function_privilege('authenticated',p.oid,'EXECUTE');
-- Inventory only. Hotfix never alters publications. Sensitive roster tables should be removed by owner.
select pt.pubname,pt.schemaname,pt.tablename,c.relreplident as replica_identity,
 pt.tablename in ('trip_members','groups','group_members') as recommend_owner_removal
from pg_catalog.pg_publication_tables pt join pg_catalog.pg_namespace n on n.nspname=pt.schemaname
join pg_catalog.pg_class c on c.relnamespace=n.oid and c.relname=pt.tablename
where pt.pubname='supabase_realtime' order by pt.schemaname,pt.tablename;
commit;
