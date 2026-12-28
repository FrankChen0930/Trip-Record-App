-- Runtime input is an auth.users UUID; never infer Owner from the legacy admin role.
do $$ declare n integer; begin
 if nullif(current_setting('app_upgrade.owner_user_id',true),'') is null then raise exception 'OWNER_INPUT_REQUIRED'; end if;
 select count(*) into n from public.trip_members m join auth.users u on u.id=m.user_id
 where m.user_id=current_setting('app_upgrade.owner_user_id')::uuid and m.status='active';
 if n<>1 then raise exception 'OWNER_ACTIVE_BINDING_REQUIRED'; end if;
 update public.trip_members set platform_role='owner' where user_id=current_setting('app_upgrade.owner_user_id')::uuid;
 if exists(select 1 from public.trip_expenses where amount is null or amount::text in ('NaN','Infinity','-Infinity')
  or (currency='TWD' and amount_minor is distinct from round(amount*100)::bigint)) then
  raise exception 'EXPENSE_BACKFILL_REVIEW_REQUIRED';
 end if;
end $$;
-- Boolean compatibility gate; revocation, private visibility and maintenance stay live.
create or replace function public.app_legacy_editor(p_trip uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.app_is_active_member()
 and exists(select 1 from app_phase1.state where active)
 and not exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock')
 and exists(select 1 from public.trips t join public.legacy_trip_access a on a.trip_id=t.id
  where t.id=p_trip and t.legacy_eligible and t.legacy_group_edit and t.visibility<>'private'
  and t.group_id in(select public.app_member_group_ids()) and a.member_id=public.app_current_member_id())
$$;
revoke all on function public.app_legacy_editor(uuid) from public,anon,authenticated;
grant execute on function public.app_legacy_editor(uuid) to authenticated;
-- Preserve the frozen compatibility relation, never turn group members into participants.
-- Expose only the caller's qualification. No roster, private document or organizer grant.
create or replace function public.app_trip_authorization_facts(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; legacy boolean; begin
 perform app_phase1.require_operations();
 if not public.app_can_read_trip(p_trip) then return null; end if;
 legacy:=public.app_legacy_editor(p_trip);
 select jsonb_build_object('id',t.id,'groupId',t.group_id,'visibility',t.visibility,
  'organizerMemberId',case when t.organizer_member_id=public.app_current_member_id() then t.organizer_member_id else null end,
  'participants',coalesce((select jsonb_agg(jsonb_build_object('tripId',p.trip_id,'memberId',p.member_id,'kind',p.kind))
   from public.trip_participants p where p.trip_id=t.id and p.member_id=public.app_current_member_id()),'[]'),
  'legacyGroupEdit',coalesce(legacy,false),
  'legacySnapshotMemberIds',case when legacy then jsonb_build_array(public.app_current_member_id()) else '[]'::jsonb end)
 into result from public.trips t where t.id=p_trip and t.group_id is not null;
 if public.app_trip_role(p_trip) in ('organizer','participant') or legacy then
  select result||jsonb_build_object('lifecycle',public.app_effective_lifecycle(p_trip),'manualLifecycle',t.manual_lifecycle,'version',t.version,
   'startLocalDate',t.start_date,'endLocalDate',t.end_date,'startTimezone',t.start_timezone,'endTimezone',t.end_timezone)
  into result from public.trips t where t.id=p_trip;
 end if;
 return result;
end $$;
revoke all on function public.app_trip_authorization_facts(uuid) from public,anon,authenticated;
grant execute on function public.app_trip_authorization_facts(uuid) to authenticated;
-- trip_accommodations stays in place. Plan/detail already read it; no lodging_stays,
-- booking_payment_events or trip_expenses are synthesized, so no duplicate charges.

-- Restore only old shared table shapes for the frozen old group. New private booking
-- details and participants remain closed; lifecycle/undo/version policies and triggers remain.
do $$ declare tab text; mode text; cmd text; expr text; parent text; begin
 foreach tab in array array['trip_accommodations','trip_journals','trip_member_ticket_status','trip_itinerary'] loop
  parent:=case when tab='trip_member_ticket_status' then '(select i.trip_id from public.trip_itinerary i where i.id=itinerary_id)' else 'trip_id' end;
  expr:='public.app_legacy_editor('||parent||')';
  if tab='trip_itinerary' then expr:='public.app_can_edit_trip(trip_id) and (item_type=''activity'' or (item_type=''ticket'' and public.app_legacy_editor(trip_id)))'; end if;
  foreach mode in array array['allow','guard'] loop
   foreach cmd in array array['select','insert','update','delete'] loop
    execute format('drop policy phase1_%s_%s on public.%I',mode,cmd,tab);
    execute format('create policy phase1_%s_%s on public.%I %s for %s to authenticated %s',mode,cmd,tab,
     case when mode='guard' then 'as restrictive' else '' end,cmd,
     case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
   end loop;
  end loop;
 end loop;
end $$;
create or replace function app_pretrip.candidate_allowed(p_trip uuid,p_category text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.app_can_edit_trip(p_trip) and (p_category='attraction'
 or (public.app_legacy_editor(p_trip) and p_category in ('accommodation','note'))
 or (app_pretrip.enabled(p_trip) and p_category in ('spot','restaurant','cafe','shopping','accommodation','entertainment','nightlife','transport','amenity','medical','other')))
$$;
-- New legacy expenses still have a verified author; unknown historical authors remain immutable.
do $$ declare mode text; cmd text; expr text; begin
 expr:='(public.app_trip_writable(trip_id) or (public.app_legacy_editor(trip_id) and public.app_trip_content_writable(trip_id,''trip_expenses'',''UPDATE''))) and created_by=public.app_current_member_id()';
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['insert','update','delete'] loop
   execute format('drop policy phase1_%s_%s on public.trip_expenses',mode,cmd);
   execute format('create policy phase1_%s_%s on public.trip_expenses %s for %s to authenticated %s',mode,cmd,
    case when mode='guard' then 'as restrictive' else '' end,cmd,
    case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
-- Accounting roster, not participant authority. Never include late group joiners.
create or replace function public.app_list_trip_companions(p_trip uuid) returns table(member_id uuid,nickname text)
language plpgsql stable security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not coalesce(public.app_legacy_editor(p_trip),false) then raise exception 'TRIP_FORBIDDEN' using errcode='42501'; end if;
 return query select a.member_id,m.nickname from public.legacy_trip_access a
 join public.trips t on t.id=a.trip_id join public.group_members gm on gm.group_id=t.group_id and gm.member_id=a.member_id
 join public.trip_members m on m.id=a.member_id where a.trip_id=p_trip;
end $$;
revoke all on function public.app_list_trip_companions(uuid) from public,anon,authenticated;
grant execute on function public.app_list_trip_companions(uuid) to authenticated;

-- Legacy AI supports shared candidates only. Keep App's frozen qualification, lifecycle,
-- kill switches and lock order; never infer participants or open the new pretrip model.
create or replace function app_import.guard(p_trip uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 -- Lock the same parent as all pretrip/lifecycle writers before any child/ledger.
 perform 1 from public.trips where id=p_trip for update;
 if not found then raise exception 'IMPORT_FORBIDDEN' using errcode='42501'; end if;
 -- Serialize status/membership and kill-switch changes for the duration of this call.
 perform 1 from public.trip_members where id=public.app_current_member_id() for share;
 perform 1 from public.trip_participants where trip_id=p_trip and member_id=public.app_current_member_id() for share;
 -- Legacy revocations serialize with the same trip/member locks and these frozen rows.
 perform 1 from public.legacy_trip_access where trip_id=p_trip and member_id=public.app_current_member_id() for share;
 perform 1 from public.group_members where member_id=public.app_current_member_id()
  and group_id=(select group_id from public.trips where id=p_trip) for share;
 perform 1 from app_import.state for share;
 perform 1 from app_phase1.state for share;
 if app_import.uid() is null or public.app_current_member_id() is null or not public.app_is_active_member()
 or not app_import.allowed(p_trip)
 or not exists(select 1 from app_import.state where enabled)
 or not exists(select 1 from app_phase1.state where active)
 or exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock')
 then raise exception 'IMPORT_FORBIDDEN' using errcode='42501'; end if;
end $$;
create or replace function app_import.allowed(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select app_import.uid() is not null and public.app_is_active_member() and (
 (public.app_trip_role(p_trip) in ('organizer','participant') and public.app_trip_writable(p_trip)
  and exists(select 1 from public.trips where id=p_trip and not legacy_eligible))
 or (public.app_legacy_editor(p_trip) and public.app_trip_content_writable(p_trip,'trip_bucket_list','UPDATE')))
 and exists(select 1 from app_import.state where enabled) and exists(select 1 from app_phase1.state where active)
 and not exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock')
$$;

-- These restricted writers may inspect references for snapshot/undo protection, but
-- legacy imports cannot write notes, plans or itinerary through any raw import RPC.
do $$ declare tab text; cmd text; begin
 foreach tab in array array['trip_memos','trip_plans','trip_itinerary'] loop
  foreach cmd in array array['insert','update','delete'] loop
   execute format('create policy legacy_import_%s on public.%I as restrictive for %s to app_import_adapter %s',cmd,tab,cmd,
    case when cmd='insert' then 'with check (not public.app_legacy_editor(trip_id))'
    when cmd='update' then 'using (not public.app_legacy_editor(trip_id)) with check (not public.app_legacy_editor(trip_id))'
    else 'using (not public.app_legacy_editor(trip_id))' end);
  end loop;
 end loop;
end $$;
-- Same candidate row/category fence as the old App, including pre-existing free-text categories.
create policy legacy_import_category_read on public.trip_bucket_list as restrictive for select to app_import_adapter
 using (not public.app_legacy_editor(trip_id) or category in ('attraction','accommodation','note'));
create policy legacy_import_category on public.trip_bucket_list as restrictive for insert to app_import_adapter
 with check (not public.app_legacy_editor(trip_id) or category in ('attraction','accommodation','note'));
create policy legacy_import_category_update on public.trip_bucket_list as restrictive for update to app_import_adapter
 using (not public.app_legacy_editor(trip_id) or category in ('attraction','accommodation','note'))
 with check (not public.app_legacy_editor(trip_id) or category in ('attraction','accommodation','note'));
grant execute on function public.app_legacy_editor(uuid) to app_import_adapter;
create or replace function public.app_import_access(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_import.guard(p_trip);
 return jsonb_build_object('actorMemberId',public.app_current_member_id(),'canWrite',true,'allowedTargets',jsonb_build_array(jsonb_build_object('type','trip','id',p_trip)),
 'scopes',jsonb_build_array(jsonb_build_object('target',jsonb_build_object('type','trip','id',p_trip),'listIds','[]'::jsonb,'memberIds','[]'::jsonb,'planIds',case when public.app_legacy_editor(p_trip) then '[]'::jsonb else coalesce((select jsonb_agg(id order by id) from public.trip_plans where trip_id=p_trip and id is distinct from (select active_plan_id from public.trips where id=p_trip)),'[]') end)),
 'canFillSharedPlaces',true,'allowPersonalPreferences',false,'candidateTarget',true,'supportedKinds',case when public.app_legacy_editor(p_trip) then jsonb_build_array('candidate','place') else jsonb_build_array('candidate','place','note','guide','checklist','plan_draft','itinerary') end);
end $$;
