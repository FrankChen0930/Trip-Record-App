-- LOCAL REHEARSAL ONLY. Freeze Phase 1 writes before rollback.
-- Retains all additive columns, participants, receipts and audit evidence. No data deletion.
begin;
do $$ declare p record; t text; begin
 if not exists(select 1 from app_phase1.state where active) then raise exception 'PHASE1_NOT_ACTIVE'; end if;
 for p in select tablename,policyname from pg_policies where schemaname='public' and ((tablename in ('trips','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals') and policyname in ('phase1_allow_select','phase1_guard_select','phase1_allow_insert','phase1_guard_insert','phase1_allow_update','phase1_guard_update','phase1_allow_delete','phase1_guard_delete')) or (tablename in ('trip_participants','invitations','invite_applications','invitation_receipts','audit_logs') and policyname in ('phase1_read','phase1_read_guard'))) loop execute format('drop policy %I on public.%I',p.policyname,p.tablename); end loop;
 execute 'drop policy if exists phase1_wish_owner_guard on public.wish_places';
 if to_regclass('storage.objects') is not null then execute 'drop policy if exists phase1_media_pending on storage.objects'; end if;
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
grant insert,update,delete on public.group_members to authenticated;
grant insert,delete on public.trip_members to authenticated;
update app_phase1.state set active=false;
commit;
