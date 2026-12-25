-- OWNER emergency step, independent of Data API. Keep media buckets PRIVATE.
-- Replaces this exact known policy so a drifted definition cannot make relock a no-op.
-- Leaves legacy policies and hotfix guards unchanged. Other storage tables unaffected.
begin;
-- Supabase: storage.objects is owned by supabase_storage_admin, so postgres cannot ALTER it.
-- RLS is already on there; still fail closed (error) if it is off and cannot be enabled.
do $$ begin
 if exists(select 1 from pg_catalog.pg_class where oid='storage.objects'::regclass and not relrowsecurity) then
  alter table storage.objects enable row level security;
 end if;
end $$;
update storage.buckets set public=false where id in ('trip-covers','trip-photos');
drop policy if exists trip_record_emergency_lockdown on storage.objects;
create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id not in ('trip-covers','trip-photos')) with check (bucket_id not in ('trip-covers','trip-photos'));
commit;
