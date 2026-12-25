-- Assumptions: inferred baseline columns; 13 public tables; postgres owner; Supabase auth.uid()/auth.users.
-- trips.group_id is scalar UUID; no photo uploader column; wish_places.found_by is member UUID.
-- Existing policies retained but bounded by restrictive guards; unknown exposed views/RPCs require dump review.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
begin read only;
select 'members_total' as check_name,count(*) as n from public.trip_members
union all select 'members_bound',count(*) from public.trip_members where user_id is not null
union all select 'members_unbound',count(*) from public.trip_members where user_id is null
union all select 'duplicate_user_ids',count(*) from (select user_id from public.trip_members where user_id is not null group by user_id having count(*)>1) d
union all select 'duplicate_emails',count(*) from (select lower(email) from public.trip_members where email is not null group by lower(email) having count(*)>1) d
union all select 'active_admins',count(*) from public.trip_members m where role='admin' and user_id is not null and (select count(*) from public.trip_members x where x.user_id=m.user_id)=1
union all select 'trips_without_group',count(*) from public.trips where group_id is null
union all select 'trips_dangling_group',count(*) from public.trips t where group_id is not null and not exists(select 1 from public.groups g where g.id=t.group_id);
select 'trip_itinerary' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_itinerary c;
select 'trip_accommodations' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_accommodations c;
select 'trip_photos' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_photos c;
select 'trip_expenses' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_expenses c;
select 'trip_bucket_list' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_bucket_list c;
select 'trip_memos' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_memos c;
select 'trip_journals' as table_name,count(*) as total,count(*) filter(where trip_id is null) as null_trip,count(*) filter(where trip_id is not null and not exists(select 1 from public.trips t where t.id=c.trip_id)) as dangling_trip from public.trip_journals c;
select count(*) as tickets_missing_itinerary from public.trip_member_ticket_status s where not exists(select 1 from public.trip_itinerary i where i.id=s.itinerary_id);
select count(*) as existing_public_policies from pg_catalog.pg_policies where schemaname='public';
select count(*) filter(where is_storage and (storage_path is null or storage_path='')) as storage_photos_missing_key,
 count(*) filter(where is_storage and trip_id is not null and storage_path not like 'trips/' || trip_id::text || '/%') as storage_photos_wrong_prefix
from public.trip_photos;
select count(*) as duplicate_storage_key_groups from (select storage_path from public.trip_photos where storage_path is not null group by storage_path having count(*)>1) d;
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
-- Realtime inventory only: no data payloads, no publication changes.
select pubname,puballtables,pubinsert,pubupdate,pubdelete,pubtruncate
from pg_catalog.pg_publication where pubname='supabase_realtime';
select pt.pubname,pt.schemaname,pt.tablename,c.relreplident as replica_identity
from pg_catalog.pg_publication_tables pt
join pg_catalog.pg_namespace n on n.nspname=pt.schemaname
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
select p.pubname,n.nspname as published_schema
from pg_catalog.pg_publication_namespace pn
join pg_catalog.pg_publication p on p.oid=pn.pnpubid
join pg_catalog.pg_namespace n on n.oid=pn.pnnspid where p.pubname='supabase_realtime';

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
