-- STAGING-ONLY, reproduces insecure legacy ACL; apply only to an isolated staging project with synthetic data; never to production
-- Owner-confirmed 13-table legacy grants; no default grants on future objects.
grant usage on schema public to anon,authenticated,service_role;
grant all on public.groups,public.group_members,public.trip_members,public.trips,
 public.trip_itinerary,public.trip_accommodations,public.trip_photos,
 public.trip_member_ticket_status,public.trip_expenses,public.trip_bucket_list,
 public.trip_memos,public.trip_journals,public.wish_places to anon,authenticated,service_role;
-- Owner-confirmed legacy publication: only itinerary. Fresh isolated staging only.
do $$ begin
 if not exists(select 1 from pg_publication where pubname='supabase_realtime') then
  create publication supabase_realtime;
 end if;
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and puballtables)
 or exists(select 1 from pg_publication_namespace where pnpubid=(select oid from pg_publication where pubname='supabase_realtime'))
 or exists(select 1 from pg_publication_tables where pubname='supabase_realtime')
 then raise exception 'STAGING_PUBLICATION_NOT_EMPTY'; end if;
 alter publication supabase_realtime add table public.trip_itinerary;
end $$;
