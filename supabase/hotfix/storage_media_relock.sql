-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING
-- OWNER emergency step, independent of Data API. Does not enable bucket public access.
begin;
do $$ begin
 if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='trip_record_emergency_lockdown') then
  execute $q$create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon,authenticated
   using (bucket_id not in ('trip-covers','trip-photos')) with check (bucket_id not in ('trip-covers','trip-photos'))$q$;
 end if;
end $$;
commit;
