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
-- R5-1 trigger inventory: enabled state and exact invoker function configuration.
select n.nspname as table_schema,c.relname as table_name,t.tgname as trigger_name,
 t.tgenabled,p.proname as function_name,p.prosecdef,p.proconfig
from pg_catalog.pg_trigger t
join pg_catalog.pg_class c on c.oid=t.tgrelid
join pg_catalog.pg_namespace n on n.oid=c.relnamespace
join pg_catalog.pg_proc p on p.oid=t.tgfoid
where n.nspname='public' and t.tgname in ('hotfix_cover_reference','hotfix_photo_reference')
order by c.relname,t.tgname;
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
select n.nspname as sequence_schema,c.relname as sequence_name,r.role,p.privilege,
 case when r.role='PUBLIC' then exists(select 1 from pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('S',c.relowner))) a where a.grantee=0 and a.privilege_type=p.privilege)
 else has_sequence_privilege(r.role,c.oid,p.privilege) end as granted
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
cross join (values ('anon'),('authenticated'),('PUBLIC')) r(role)
cross join (values ('USAGE'),('SELECT'),('UPDATE')) p(privilege)
where c.relkind='S' and (n.nspname='public' or exists(
 select 1 from pg_catalog.pg_depend d join pg_catalog.pg_attrdef ad on ad.oid=d.objid
 join pg_catalog.pg_class t on t.oid=ad.adrelid join pg_catalog.pg_namespace tn on tn.oid=t.relnamespace
 where d.classid='pg_catalog.pg_attrdef'::regclass and d.refclassid='pg_catalog.pg_class'::regclass
 and d.refobjid=c.oid and tn.nspname='public'
 and t.relname=any(array['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'])
)) order by n.nspname,c.relname,r.role,p.privilege;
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
where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(array['public.app_current_member_id()','public.app_is_active_member()','public.app_is_admin()','public.app_member_group_ids()','public.app_can_access_trip(uuid)','public.app_can_read_member(uuid)','public.app_list_members()','public.app_claim_member_by_verified_email()','public.app_admin_update_member(uuid,text,text,uuid)','public.app_photo_object_shared(uuid)','public.app_storage_media_allowed(text,text,text,uuid,uuid)']) as a(signature) where p.oid=to_regprocedure(a.signature)) and has_function_privilege('authenticated',p.oid,'EXECUTE');
-- Inventory only. Optional 00400 owner draft removes 13 app tables; verify its result separately.
select pt.pubname,pt.schemaname,pt.tablename,c.relreplident as replica_identity,
 -- Preserve the existing roster warning field; C removal targets are a separate contract.
 pt.tablename in ('trip_members','groups','group_members') as recommend_owner_removal,
 pt.tablename in ('trip_members','groups','group_members','trips','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places') as hotfix_realtime_removal_target
from pg_catalog.pg_publication_tables pt join pg_catalog.pg_namespace n on n.nspname=pt.schemaname
join pg_catalog.pg_class c on c.relnamespace=n.oid and c.relname=pt.tablename
where pt.pubname='supabase_realtime' order by pt.schemaname,pt.tablename;
-- Explicit state includes absent publication and unpublished public tables.
select c.relname as table_name,c.relreplident as replica_identity,
 exists(select 1 from pg_catalog.pg_publication_tables pt where pt.pubname='supabase_realtime'
   and pt.schemaname=n.nspname and pt.tablename=c.relname) as published,
 case when p.oid is null then 'publication absent'
   when p.puballtables then 'all-tables'
   when exists(select 1 from pg_catalog.pg_publication_namespace pn where pn.pnpubid=p.oid) then 'schema-scoped'
   when exists(select 1 from pg_catalog.pg_publication_tables pt where pt.pubname=p.pubname
     and pt.schemaname=n.nspname and pt.tablename=c.relname) then 'published'
   else 'not published' end as publication_status
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
left join pg_catalog.pg_publication p on p.pubname='supabase_realtime'
where n.nspname='public' and c.relkind in ('r','p') order by c.relname;
-- Owned sequences and default references, including unowned/shared nextval sequences.
select distinct sn.nspname as sequence_schema,seq.relname as sequence_name,
 tn.nspname as table_schema,t.relname as table_name,a.attname as column_name,
 case when ad.oid is not null then 'default' else 'owned' end as dependency_kind
from pg_catalog.pg_class seq
 join pg_catalog.pg_namespace sn on sn.oid=seq.relnamespace
 join pg_catalog.pg_depend d on (
   (d.classid='pg_catalog.pg_class'::regclass and d.refclassid='pg_catalog.pg_class'::regclass and d.objid=seq.oid and d.deptype in ('a','i'))
   or (d.refclassid='pg_catalog.pg_class'::regclass and d.refobjid=seq.oid and d.classid='pg_catalog.pg_attrdef'::regclass)
 )
 left join pg_catalog.pg_attrdef ad on d.classid='pg_catalog.pg_attrdef'::regclass and ad.oid=d.objid
 join pg_catalog.pg_class t on t.oid=case when ad.oid is not null then ad.adrelid else d.refobjid end
 join pg_catalog.pg_namespace tn on tn.oid=t.relnamespace
 join pg_catalog.pg_attribute a on a.attrelid=t.oid and a.attnum=case when ad.oid is not null then ad.adnum else d.refobjsubid end and not a.attisdropped
 where seq.relkind='S' and tn.nspname='public'
 and t.relname=any(array['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'])
order by sequence_schema,sequence_name,table_name,column_name,dependency_kind;

-- RC8: normalized identities, ticket pairs, exact six-policy inventory, UUID default ACL.
select 'duplicate_normalized_email_groups' as check_name,count(*) as n from
 (select lower(btrim(email)) from public.trip_members where email is not null group by lower(btrim(email)) having count(*)>1) d
union all select 'emails_with_outer_spaces',count(*) from public.trip_members where email<>btrim(email)
union all select 'emails_with_outer_whitespace',count(*) from public.trip_members where email ~ '^[[:space:]]|[[:space:]]$'
union all select 'blank_emails',count(*) from public.trip_members where email is not null and btrim(email)=''
union all select 'duplicate_ticket_pair_groups',count(*) from
 (select itinerary_id,member_name from public.trip_member_ticket_status where itinerary_id is not null group by itinerary_id,member_name having count(*)>1) d;
with expected(tablename) as (values ('trip_expenses'),('trip_itinerary'),('trip_member_ticket_status'),('trip_members'),('trip_photos'),('trips'))
select e.tablename as legacy_table, p.policyname is not null as policy_present,
 coalesce(p.permissive='PERMISSIVE' and p.roles=array['anon']::name[] and p.cmd='ALL' and p.qual='true' and p.with_check='true',false) as fingerprint_matches
from expected e left join pg_policies p on p.schemaname='public' and p.tablename=e.tablename and p.policyname=e.tablename
order by e.tablename;
-- Function schema is NOT inferred from the printed default expression.
select n.nspname as function_schema,p.proname as uuid_function,
 has_schema_privilege('authenticated',n.oid,'USAGE') as authenticated_schema_usage,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 exists(select 1 from pg_depend d join pg_attrdef ad on d.classid='pg_attrdef'::regclass and d.objid=ad.oid
   join pg_class c on c.oid=ad.adrelid where d.refclassid='pg_proc'::regclass and d.refobjid=p.oid and c.relnamespace='public'::regnamespace) as used_by_public_default
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where p.proname in ('uuid_generate_v4','gen_random_uuid') and p.pronargs=0 and p.prorettype='uuid'::regtype
order by n.nspname,p.proname;
commit;
