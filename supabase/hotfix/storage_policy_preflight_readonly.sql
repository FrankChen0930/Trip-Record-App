-- VERIFIED owner-reported production inventory 2026-12-25; re-verify at apply time.
-- Read only. All storage tables, including buckets/multipart/prefixes; no name filter.
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_catalog.pg_policies where schemaname='storage' order by tablename,policyname;
-- Review other buckets before cleanup: client access will become denied by default.
select id,public from storage.buckets order by id;
-- Normalization: lower case, collapsed whitespace, optional ::text casts.
-- Names remain exact. NULL WITH CHECK is distinct from an explicit expression.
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
select case when count(*)=0 then 'MATCH' else 'DRIFT' end as fingerprint,
 coalesce(array_agg(policyname order by policyname) filter(where policyname is not null),array[]::text[]) as differing_policy_names
from differences;
