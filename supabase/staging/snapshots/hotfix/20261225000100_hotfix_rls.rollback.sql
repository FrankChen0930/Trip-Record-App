-- DEFAULT rollback: fail closed; app locked, anon revoked, RLS enabled.
-- Does not restore legacy ACLs. Keep Data API OFF.
begin;
-- Owner MUST disable the Data API before restoring unrestricted grants.
do $$ begin
 if to_regclass('storage.objects') is not null then
  execute 'drop policy if exists hotfix_cover_insert on storage.objects';
  execute 'drop policy if exists hotfix_cover_update on storage.objects';
  execute 'drop policy if exists hotfix_cover_delete on storage.objects';
  execute 'drop policy if exists hotfix_cover_guard_authenticated_insert on storage.objects';
  execute 'drop policy if exists hotfix_cover_guard_authenticated_update on storage.objects';
  execute 'drop policy if exists hotfix_cover_guard_authenticated_delete on storage.objects';
  execute 'drop policy if exists hotfix_cover_guard_anon_insert on storage.objects';
  execute 'drop policy if exists hotfix_cover_guard_anon_update on storage.objects';
  execute 'drop policy if exists hotfix_cover_guard_anon_delete on storage.objects';
 end if;
end $$;
drop policy if exists hotfix_allow_all on public.groups;
drop policy if exists hotfix_guard_all on public.groups;
drop policy if exists hotfix_allow_select on public.groups;
drop policy if exists hotfix_guard_select on public.groups;
drop policy if exists hotfix_allow_insert on public.groups;
drop policy if exists hotfix_guard_insert on public.groups;
drop policy if exists hotfix_allow_update on public.groups;
drop policy if exists hotfix_guard_update on public.groups;
drop policy if exists hotfix_allow_delete on public.groups;
drop policy if exists hotfix_guard_delete on public.groups;
alter table public.groups enable row level security;
drop policy if exists hotfix_allow_all on public.trips;
drop policy if exists hotfix_guard_all on public.trips;
drop policy if exists hotfix_allow_select on public.trips;
drop policy if exists hotfix_guard_select on public.trips;
drop policy if exists hotfix_allow_insert on public.trips;
drop policy if exists hotfix_guard_insert on public.trips;
drop policy if exists hotfix_allow_update on public.trips;
drop policy if exists hotfix_guard_update on public.trips;
drop policy if exists hotfix_allow_delete on public.trips;
drop policy if exists hotfix_guard_delete on public.trips;
alter table public.trips enable row level security;
drop policy if exists hotfix_allow_all on public.trip_members;
drop policy if exists hotfix_guard_all on public.trip_members;
drop policy if exists hotfix_allow_select on public.trip_members;
drop policy if exists hotfix_guard_select on public.trip_members;
drop policy if exists hotfix_allow_insert on public.trip_members;
drop policy if exists hotfix_guard_insert on public.trip_members;
drop policy if exists hotfix_allow_update on public.trip_members;
drop policy if exists hotfix_guard_update on public.trip_members;
drop policy if exists hotfix_allow_delete on public.trip_members;
drop policy if exists hotfix_guard_delete on public.trip_members;
alter table public.trip_members enable row level security;
drop policy if exists hotfix_allow_all on public.group_members;
drop policy if exists hotfix_guard_all on public.group_members;
drop policy if exists hotfix_allow_select on public.group_members;
drop policy if exists hotfix_guard_select on public.group_members;
drop policy if exists hotfix_allow_insert on public.group_members;
drop policy if exists hotfix_guard_insert on public.group_members;
drop policy if exists hotfix_allow_update on public.group_members;
drop policy if exists hotfix_guard_update on public.group_members;
drop policy if exists hotfix_allow_delete on public.group_members;
drop policy if exists hotfix_guard_delete on public.group_members;
alter table public.group_members enable row level security;
drop policy if exists hotfix_allow_all on public.trip_itinerary;
drop policy if exists hotfix_guard_all on public.trip_itinerary;
drop policy if exists hotfix_allow_select on public.trip_itinerary;
drop policy if exists hotfix_guard_select on public.trip_itinerary;
drop policy if exists hotfix_allow_insert on public.trip_itinerary;
drop policy if exists hotfix_guard_insert on public.trip_itinerary;
drop policy if exists hotfix_allow_update on public.trip_itinerary;
drop policy if exists hotfix_guard_update on public.trip_itinerary;
drop policy if exists hotfix_allow_delete on public.trip_itinerary;
drop policy if exists hotfix_guard_delete on public.trip_itinerary;
alter table public.trip_itinerary enable row level security;
drop policy if exists hotfix_allow_all on public.trip_accommodations;
drop policy if exists hotfix_guard_all on public.trip_accommodations;
drop policy if exists hotfix_allow_select on public.trip_accommodations;
drop policy if exists hotfix_guard_select on public.trip_accommodations;
drop policy if exists hotfix_allow_insert on public.trip_accommodations;
drop policy if exists hotfix_guard_insert on public.trip_accommodations;
drop policy if exists hotfix_allow_update on public.trip_accommodations;
drop policy if exists hotfix_guard_update on public.trip_accommodations;
drop policy if exists hotfix_allow_delete on public.trip_accommodations;
drop policy if exists hotfix_guard_delete on public.trip_accommodations;
alter table public.trip_accommodations enable row level security;
drop policy if exists hotfix_allow_all on public.trip_photos;
drop policy if exists hotfix_guard_all on public.trip_photos;
drop policy if exists hotfix_allow_select on public.trip_photos;
drop policy if exists hotfix_guard_select on public.trip_photos;
drop policy if exists hotfix_allow_insert on public.trip_photos;
drop policy if exists hotfix_guard_insert on public.trip_photos;
drop policy if exists hotfix_allow_update on public.trip_photos;
drop policy if exists hotfix_guard_update on public.trip_photos;
drop policy if exists hotfix_allow_delete on public.trip_photos;
drop policy if exists hotfix_guard_delete on public.trip_photos;
alter table public.trip_photos enable row level security;
drop policy if exists hotfix_allow_all on public.trip_member_ticket_status;
drop policy if exists hotfix_guard_all on public.trip_member_ticket_status;
drop policy if exists hotfix_allow_select on public.trip_member_ticket_status;
drop policy if exists hotfix_guard_select on public.trip_member_ticket_status;
drop policy if exists hotfix_allow_insert on public.trip_member_ticket_status;
drop policy if exists hotfix_guard_insert on public.trip_member_ticket_status;
drop policy if exists hotfix_allow_update on public.trip_member_ticket_status;
drop policy if exists hotfix_guard_update on public.trip_member_ticket_status;
drop policy if exists hotfix_allow_delete on public.trip_member_ticket_status;
drop policy if exists hotfix_guard_delete on public.trip_member_ticket_status;
alter table public.trip_member_ticket_status enable row level security;
drop policy if exists hotfix_allow_all on public.trip_expenses;
drop policy if exists hotfix_guard_all on public.trip_expenses;
drop policy if exists hotfix_allow_select on public.trip_expenses;
drop policy if exists hotfix_guard_select on public.trip_expenses;
drop policy if exists hotfix_allow_insert on public.trip_expenses;
drop policy if exists hotfix_guard_insert on public.trip_expenses;
drop policy if exists hotfix_allow_update on public.trip_expenses;
drop policy if exists hotfix_guard_update on public.trip_expenses;
drop policy if exists hotfix_allow_delete on public.trip_expenses;
drop policy if exists hotfix_guard_delete on public.trip_expenses;
alter table public.trip_expenses enable row level security;
drop policy if exists hotfix_allow_all on public.trip_bucket_list;
drop policy if exists hotfix_guard_all on public.trip_bucket_list;
drop policy if exists hotfix_allow_select on public.trip_bucket_list;
drop policy if exists hotfix_guard_select on public.trip_bucket_list;
drop policy if exists hotfix_allow_insert on public.trip_bucket_list;
drop policy if exists hotfix_guard_insert on public.trip_bucket_list;
drop policy if exists hotfix_allow_update on public.trip_bucket_list;
drop policy if exists hotfix_guard_update on public.trip_bucket_list;
drop policy if exists hotfix_allow_delete on public.trip_bucket_list;
drop policy if exists hotfix_guard_delete on public.trip_bucket_list;
alter table public.trip_bucket_list enable row level security;
drop policy if exists hotfix_allow_all on public.trip_memos;
drop policy if exists hotfix_guard_all on public.trip_memos;
drop policy if exists hotfix_allow_select on public.trip_memos;
drop policy if exists hotfix_guard_select on public.trip_memos;
drop policy if exists hotfix_allow_insert on public.trip_memos;
drop policy if exists hotfix_guard_insert on public.trip_memos;
drop policy if exists hotfix_allow_update on public.trip_memos;
drop policy if exists hotfix_guard_update on public.trip_memos;
drop policy if exists hotfix_allow_delete on public.trip_memos;
drop policy if exists hotfix_guard_delete on public.trip_memos;
alter table public.trip_memos enable row level security;
drop policy if exists hotfix_allow_all on public.trip_journals;
drop policy if exists hotfix_guard_all on public.trip_journals;
drop policy if exists hotfix_allow_select on public.trip_journals;
drop policy if exists hotfix_guard_select on public.trip_journals;
drop policy if exists hotfix_allow_insert on public.trip_journals;
drop policy if exists hotfix_guard_insert on public.trip_journals;
drop policy if exists hotfix_allow_update on public.trip_journals;
drop policy if exists hotfix_guard_update on public.trip_journals;
drop policy if exists hotfix_allow_delete on public.trip_journals;
drop policy if exists hotfix_guard_delete on public.trip_journals;
alter table public.trip_journals enable row level security;
drop policy if exists hotfix_allow_all on public.wish_places;
drop policy if exists hotfix_guard_all on public.wish_places;
drop policy if exists hotfix_allow_select on public.wish_places;
drop policy if exists hotfix_guard_select on public.wish_places;
drop policy if exists hotfix_allow_insert on public.wish_places;
drop policy if exists hotfix_guard_insert on public.wish_places;
drop policy if exists hotfix_allow_update on public.wish_places;
drop policy if exists hotfix_guard_update on public.wish_places;
drop policy if exists hotfix_allow_delete on public.wish_places;
drop policy if exists hotfix_guard_delete on public.wish_places;
alter table public.wish_places enable row level security;
drop trigger if exists hotfix_photo_reference on public.trip_photos;
drop function if exists public.app_check_photo_reference();
drop function if exists public.app_admin_update_member(uuid,text,text,uuid);
drop function if exists public.app_claim_member_by_verified_email();
drop function if exists public.app_list_members();
drop function if exists public.app_can_read_member(uuid);
drop function if exists public.app_photo_object_shared(uuid);
drop function if exists public.app_can_access_trip(uuid);
drop function if exists public.app_member_group_ids();
drop function if exists public.app_is_admin();
drop function if exists public.app_is_active_member();
drop function if exists public.app_current_member_id();
-- Keep the private ACL snapshot for an explicitly confirmed legacy restore.
-- With hotfix functions gone, revoke application writes/reads, including column ACLs.
revoke all on all tables in schema public from public,anon,authenticated;
revoke all on all sequences in schema public from public,anon,authenticated;
do $$ declare s record; begin
 for s in select distinct seq.oid::regclass as name from pg_catalog.pg_class seq
 join pg_catalog.pg_depend d on (
   (d.classid='pg_catalog.pg_class'::regclass and d.refclassid='pg_catalog.pg_class'::regclass and d.objid=seq.oid and d.deptype in ('a','i'))
   or (d.refclassid='pg_catalog.pg_class'::regclass and d.refobjid=seq.oid and d.classid='pg_catalog.pg_attrdef'::regclass)
 )
 left join pg_catalog.pg_attrdef ad on d.classid='pg_catalog.pg_attrdef'::regclass and ad.oid=d.objid
 join pg_catalog.pg_class t on t.oid=case when ad.oid is not null then ad.adrelid else d.refobjid end
 join pg_catalog.pg_namespace tn on tn.oid=t.relnamespace
 join pg_catalog.pg_attribute col on col.attrelid=t.oid and col.attnum=case when ad.oid is not null then ad.adnum else d.refobjsubid end and not col.attisdropped
 where seq.relkind='S' and tn.nspname='public'
 and t.relname=any(array['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'])
 loop
   execute format('revoke all on sequence %s from public,anon,authenticated',s.name);
 end loop;
end $$;
do $$ declare t record; cols text; begin
 for t in select oid,relname from pg_class where relnamespace='public'::regnamespace and relkind='r' loop
  select string_agg(quote_ident(attname),',') into cols from pg_attribute where attrelid=t.oid and attnum>0 and not attisdropped;
  execute format('revoke all (%s) on public.%I from public,anon,authenticated',cols,t.relname);
 end loop;
end $$;
commit;
