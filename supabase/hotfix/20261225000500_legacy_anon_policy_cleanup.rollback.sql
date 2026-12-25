-- Recreate known policies only while anon remains locked out.
begin;
do $$ declare t text; col record; begin
 if to_regclass('app_hotfix_1_0.acl_restore') is null or to_regprocedure('public.app_is_active_member()') is null
 then raise exception 'CORE_HOTFIX_REQUIRED'; end if;
 lock table public.trip_expenses,public.trip_itinerary,public.trip_member_ticket_status,public.trip_members,public.trip_photos,public.trips in access exclusive mode;
 foreach t in array array['trip_expenses','trip_itinerary','trip_member_ticket_status','trip_members','trip_photos','trips'] loop
  if has_table_privilege('anon','public.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   or not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass)
   or not exists(select 1 from pg_policies where schemaname='public' and tablename=t
      and policyname='hotfix_guard_anon' and permissive='RESTRICTIVE' and roles=array['anon']::name[] and cmd='ALL' and qual='false' and with_check='false')
   or exists(select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t)
  then raise exception 'LEGACY_ANON_RESTORE_UNSAFE: %',t; end if;
  for col in select attnum from pg_attribute where attrelid=('public.'||t)::regclass and attnum>0 and not attisdropped loop
   if has_column_privilege('anon',('public.'||t)::regclass,col.attnum,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'LEGACY_ANON_COLUMN_ACL_UNSAFE'; end if;
  end loop;
 end loop;
 foreach t in array array['trip_expenses','trip_itinerary','trip_member_ticket_status','trip_members','trip_photos','trips'] loop execute format('create policy %I on public.%I as permissive for all to anon using(true) with check(true)',t,t); end loop;
end $$;
commit;
