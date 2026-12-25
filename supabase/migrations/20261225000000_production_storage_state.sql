-- VERIFIED: owner-reported production state, 2026-12-25 (not independently queried).
-- trip-covers (1 object), trip-photos (3 legacy objects) PRIVATE; storage.objects RLS ON.
-- Owner verification: anon/authenticated see 0 files; privileged admin sees 4.
-- VERIFIED: exact seven legacy PERMISSIVE policies and restrictive lockdown below.
-- Owner-reported 2026-12-25; re-verify at apply time against the storage inventory.
-- Local missing buckets use name=id.
-- R2 public development URL disabled, no custom domain (~1.08k objects / 826 MB).
-- R2 state is recorded only: this migration makes no cloud requests.
-- Local/dev reproduction only. Owner ALREADY applied this state; DO NOT re-apply in prod.
do $$ begin
 if to_regclass('storage.buckets') is not null then
  execute $q$insert into storage.buckets(id,name,public)
   values('trip-covers','trip-covers',false),('trip-photos','trip-photos',false)
   on conflict(id) do update set public=false$q$;
 end if;
 if to_regclass('storage.objects') is not null then
  -- Owned by supabase_storage_admin on real Supabase; only needed where RLS is off.
  if exists(select 1 from pg_catalog.pg_class where oid='storage.objects'::regclass and not relrowsecurity) then
   execute 'alter table storage.objects enable row level security';
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='Public Delete/Update Covers') then
   execute $q$create policy "Public Delete/Update Covers" on storage.objects as permissive for all to public using (bucket_id = 'trip-covers'::text)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='Public Insert Covers') then
   execute $q$create policy "Public Insert Covers" on storage.objects as permissive for insert to public with check (bucket_id = 'trip-covers'::text)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='Public Read Covers') then
   execute $q$create policy "Public Read Covers" on storage.objects as permissive for select to public using (bucket_id = 'trip-covers'::text)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='all 156oi09_0') then
   execute $q$create policy "all 156oi09_0" on storage.objects as permissive for select to public using (true)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='all 156oi09_1') then
   execute $q$create policy "all 156oi09_1" on storage.objects as permissive for insert to public with check (true)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='all 156oi09_2') then
   execute $q$create policy "all 156oi09_2" on storage.objects as permissive for update to public using (true)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='all 156oi09_3') then
   execute $q$create policy "all 156oi09_3" on storage.objects as permissive for delete to public using (true)$q$;
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='trip_record_emergency_lockdown') then
   execute $q$create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon, authenticated
    using (bucket_id not in ('trip-covers','trip-photos'))
    with check (bucket_id not in ('trip-covers','trip-photos'))$q$;
  end if;
 end if;
end $$;
