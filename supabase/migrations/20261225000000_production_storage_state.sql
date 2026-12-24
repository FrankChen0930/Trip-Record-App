-- VERIFIED: owner-reported production state, 2026-12-25 (not independently queried).
-- trip-covers (1 object), trip-photos (3 legacy objects) PRIVATE; storage.objects RLS ON.
-- Owner verification: anon/authenticated see 0 files; privileged admin sees 4.
-- Emergency policy definition below is owner-confirmed. 7 legacy PERMISSIVE policies
-- exist (4 unconditional TO PUBLIC CRUD); names/definitions pending owner listing.
-- INFERRED: surrounding app baseline; local missing buckets use name=id.
-- No synthetic legacy policies are created here.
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
  execute 'alter table storage.objects enable row level security';
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='trip_record_emergency_lockdown') then
   execute $q$create policy trip_record_emergency_lockdown on storage.objects as restrictive for all to anon, authenticated
    using (bucket_id not in ('trip-covers','trip-photos'))
    with check (bucket_id not in ('trip-covers','trip-photos'))$q$;
  end if;
 end if;
end $$;
