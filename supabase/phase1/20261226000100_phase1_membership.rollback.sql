-- LOCAL REHEARSAL ONLY. Installs DB maintenance lock; explicit reviewed unlock required.
-- Retains all additive columns, participants, receipts and audit evidence. No data deletion.
begin;
create table if not exists app_phase1.maintenance_grants(statement text not null);
-- Persist exact pre-lock client ACLs (including column ACLs); no data-bearing object is dropped.
insert into app_phase1.maintenance_grants
 select format('grant %s on table public.%I to %I',a.privilege_type,c.relname,r.rolname)
 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
 where n.nspname='public' and c.relkind in ('r','p','v','m','f') and r.rolname='authenticated';
insert into app_phase1.maintenance_grants
 select format('grant %s (%I) on table public.%I to authenticated',a.privilege_type,att.attname,c.relname)
 from pg_attribute att join pg_class c on c.oid=att.attrelid join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(att.attacl) a join pg_roles r on r.oid=a.grantee
 where n.nspname='public' and r.rolname='authenticated';
insert into app_phase1.maintenance_grants
 select format('grant execute on function %s to authenticated',p.oid::regprocedure)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and has_function_privilege('authenticated',p.oid,'EXECUTE');
-- Include sequences outside public when owned by / used in defaults of public
-- tables, matching the hotfix's application-sequence boundary.
insert into app_phase1.maintenance_grants
 select format('grant %s on sequence %s to authenticated%s',a.privilege_type,c.oid::regclass,
 case when a.is_grantable then ' with grant option' else '' end)
 from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
 where c.relkind='S' and r.rolname='authenticated' and (c.relnamespace='public'::regnamespace or exists(
  select 1 from pg_depend d left join pg_attrdef ad on d.classid='pg_attrdef'::regclass and ad.oid=d.objid
  join pg_class t on t.oid=case when ad.oid is not null then ad.adrelid else d.refobjid end
  where t.relnamespace='public'::regnamespace and (
   (d.classid='pg_class'::regclass and d.objid=c.oid and d.refclassid='pg_class'::regclass and d.deptype in ('a','i')) or
   (d.classid='pg_attrdef'::regclass and d.refclassid='pg_class'::regclass and d.refobjid=c.oid))));
do $$ declare p record; begin
 for p in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f') loop
  execute format('revoke all on table public.%I from public,anon,authenticated',p.relname);
 end loop;
 for p in select c.relname,att.attname from pg_attribute att join pg_class c on c.oid=att.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and att.attnum>0 and not att.attisdropped and att.attacl is not null loop
  execute format('revoke all (%I) on table public.%I from public,anon,authenticated',p.attname,p.relname);
 end loop;
 for p in select fn.oid::regprocedure signature from pg_proc fn join pg_namespace n on n.oid=fn.pronamespace where n.nspname='public' loop
  execute format('revoke all on function %s from public,anon,authenticated',p.signature);
 end loop;
 for p in select c.oid::regclass as name from pg_class c where c.relkind='S' and (
 c.relnamespace='public'::regnamespace or exists(
  select 1 from pg_depend d left join pg_attrdef ad on d.classid='pg_attrdef'::regclass and ad.oid=d.objid
  join pg_class t on t.oid=case when ad.oid is not null then ad.adrelid else d.refobjid end
  where t.relnamespace='public'::regnamespace and (
   (d.classid='pg_class'::regclass and d.objid=c.oid and d.refclassid='pg_class'::regclass and d.deptype in ('a','i')) or
   (d.classid='pg_attrdef'::regclass and d.refclassid='pg_class'::regclass and d.refobjid=c.oid)))) loop
  execute format('revoke all on sequence %s from public,anon,authenticated',p.name);
 end loop;
 -- Restrictive fences remain effective even if a later script accidentally grants tables.
 for p in select tablename from pg_tables where schemaname='public' loop
  execute format('alter table public.%I enable row level security',p.tablename);
  execute format('create policy phase1_maintenance_lock on public.%I as restrictive for all to anon,authenticated using(false) with check(false)',p.tablename);
 end loop;
end $$;
do $$ declare p record; t text; begin
 if not exists(select 1 from app_phase1.state where active) then raise exception 'PHASE1_NOT_ACTIVE'; end if;
 for p in select tablename,policyname from pg_policies where schemaname='public' and ((tablename in ('trips','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals') and policyname in ('phase1_allow_select','phase1_guard_select','phase1_allow_insert','phase1_guard_insert','phase1_allow_update','phase1_guard_update','phase1_allow_delete','phase1_guard_delete')) or (tablename in ('trip_participants','invitations','invite_applications','invitation_receipts','audit_logs') and policyname in ('phase1_read','phase1_read_guard'))) loop execute format('drop policy %I on public.%I',p.policyname,p.tablename); end loop;
 execute 'drop policy if exists phase1_wish_owner_guard on public.wish_places';
 -- Keep restrictive media lockdown policies throughout rollback.
 for p in select * from app_phase1.restore order by case kind when 'function' then 0 else 1 end loop execute p.definition; end loop;
 for p in select fn.oid::regprocedure as signature from pg_proc fn join pg_namespace n on n.oid=fn.pronamespace where n.nspname='public' and fn.proname in (
 'app_current_membership','app_list_trip_participants','app_my_applications','app_list_invitations','app_list_audit_logs','app_can_manage_invitation','app_list_invite_applications','app_withdraw_application','app_set_trip_visibility','app_trip_role','app_can_read_trip','app_can_edit_trip','app_can_manage_trip','app_create_invitation','app_preview_invitation','app_accept_invitation','app_approve_application','app_reject_application','app_batch_approve_applications','app_revoke_invitation','app_trip_summaries','app_trip_shared_content','app_set_group_admin','app_set_member_status','app_remove_group_member','app_remove_trip_participant','app_add_trip_participant','app_publish_trip_item') loop execute format('revoke all on function %s from public,anon,authenticated',p.signature); end loop;
 foreach t in array array['trip_participants','invitations','invite_applications','invitation_receipts','audit_logs'] loop
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;
-- Explicitly revoke retained column ACLs too.
revoke select(id,target_type,group_id,trip_id,mode,expires_at,max_uses,used_count,created_by,revoked_at,created_at) on public.invitations from authenticated;
revoke select(id,invitation_id,status,created_at,decided_at) on public.invite_applications from authenticated;
drop trigger phase1_trip_guard on public.trips;
drop trigger phase1_organizer on public.trips;
drop trigger phase1_publication on public.trip_itinerary;
drop trigger phase1_publication on public.trip_bucket_list;
drop trigger phase1_publication on public.trip_photos;
update app_phase1.state set active=false;
commit;
