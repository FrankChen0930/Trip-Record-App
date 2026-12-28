-- Production copy. Source: supabase/phase1/20261226001000_trip_lifecycle.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT / LOCAL ONLY. Spec §1.2, §2.3, A04/A10. No historical author inference.

alter table public.trips
 add column if not exists lifecycle text not null default 'planning' check(lifecycle in ('planning','ongoing','completed','archived')),
 add column if not exists manual_lifecycle text check(manual_lifecycle in ('planning','ongoing','completed','archived')),
 add column if not exists version integer not null default 1 check(version>0);
-- Nullable for history. Trigger assigns only NEW authenticated expenses.
alter table public.trip_expenses add column if not exists created_by uuid references public.trip_members(id);
create or replace function app_phase1.expense_author_guard() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='INSERT' and current_user='authenticated' then
  if new.created_by is not null and new.created_by<>public.app_current_member_id() then raise exception 'EXPENSE_AUTHOR_FORBIDDEN' using errcode='42501'; end if;
  new.created_by=public.app_current_member_id();
 elsif tg_op='UPDATE' and (new.created_by is distinct from old.created_by or new.trip_id is distinct from old.trip_id or new.id<>old.id) then
  raise exception 'EXPENSE_AUTHOR_IMMUTABLE' using errcode='42501';
 end if;
 return new;
end $$;
drop trigger if exists phase1_expense_author on public.trip_expenses;
create trigger phase1_expense_author before insert or update on public.trip_expenses for each row execute function app_phase1.expense_author_guard();
create or replace function public.app_trip_writable(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_trip_role(p_trip) in ('organizer','participant') and exists(select 1 from public.trips t where t.id=p_trip and coalesce(t.manual_lifecycle,t.lifecycle) in ('planning','ongoing'))
$$;
revoke all on function public.app_trip_writable(uuid) from public,anon;
grant execute on function public.app_trip_writable(uuid) to authenticated;
grant select(lifecycle,manual_lifecycle,version) on public.trips to authenticated;
grant select(created_by),insert(created_by) on public.trip_expenses to authenticated;
-- No client grant for lifecycle transitions yet: Batch 4 must add reason/audit/CAS transaction.
create or replace function app_phase1.trip_version() returns trigger language plpgsql set search_path='' as $$ begin
 new.version=old.version+1; return new;
end $$;
drop trigger if exists phase1_trip_version on public.trips;
create trigger phase1_trip_version before update on public.trips for each row execute function app_phase1.trip_version();
-- Replace both permissive and restrictive expense policies, retaining the read fence.
do $$ declare mode text; cmd text; expr text; begin
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['insert','update','delete'] loop
   execute format('drop policy phase1_%s_%s on public.trip_expenses',mode,cmd);
   expr:='public.app_trip_writable(trip_id) and created_by=public.app_current_member_id()';
   execute format('create policy phase1_%s_%s on public.trip_expenses %s for %s to authenticated %s',mode,cmd,
    case when mode='guard' then 'as restrictive' else '' end,cmd,
    case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
-- Caller-scoped qualification and persistent state, no other participant IDs.
create or replace function public.app_trip_authorization_facts(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not public.app_can_read_trip(p_trip) then return null; end if;
 if public.app_trip_role(p_trip) not in ('organizer','participant') then
  return (select jsonb_build_object('id',t.id,'groupId',t.group_id,'visibility',t.visibility,
   'organizerMemberId',null,'participants','[]'::jsonb) from public.trips t where t.id=p_trip);
 end if;
 return (select jsonb_build_object('id',t.id,'groupId',t.group_id,'visibility',t.visibility,
  'organizerMemberId',case when t.organizer_member_id=public.app_current_member_id() then t.organizer_member_id else null end,
  'lifecycle',t.lifecycle,'manualLifecycle',t.manual_lifecycle,'version',t.version,
  'startLocalDate',t.start_date,'endLocalDate',t.end_date,
  'participants',coalesce((select jsonb_agg(jsonb_build_object('tripId',p.trip_id,'memberId',p.member_id,'kind',p.kind)) from public.trip_participants p where p.trip_id=t.id and p.member_id=public.app_current_member_id()),'[]'))
 from public.trips t where t.id=p_trip and t.group_id is not null);
end $$;
-- Lifecycle is an additional restriction, never a replacement for row ownership.
create or replace function public.app_trip_content_writable(p_trip uuid,p_kind text,p_op text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.app_can_edit_trip(p_trip) and exists(select 1 from public.trips t where t.id=p_trip and
 (coalesce(t.manual_lifecycle,t.lifecycle) in ('planning','ongoing') or
  (coalesce(t.manual_lifecycle,t.lifecycle)='completed' and p_kind in ('trip_photos','trip_journals') and p_op='INSERT')))
$$;
revoke all on function public.app_trip_content_writable(uuid,text,text) from public,anon;
grant execute on function public.app_trip_content_writable(uuid,text,text) to authenticated;
-- Trigger also fences SECURITY DEFINER RPCs, which bypass restrictive RLS.
-- Inspect the effective caller role, not current_user (the function owner).
create or replace function app_phase1.content_lifecycle_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare prev jsonb; nextrow jsonb; parent uuid; allowed boolean;
begin
 if current_setting('role',true)<>'authenticated' then
  if tg_op='DELETE' then return old; else return new; end if;
 end if;
 if tg_op<>'INSERT' then prev=to_jsonb(old); end if;
 if tg_op<>'DELETE' then nextrow=to_jsonb(new); end if;
 if tg_table_name='trips' and tg_op='INSERT' then return new; end if;
 -- One-way privacy reductions remain possible after closure, without content changes.
 if tg_op='UPDATE' and tg_table_name='trips' and
 (nextrow-array['visibility','legacy_group_edit','version'])=(prev-array['visibility','legacy_group_edit','version']) and
 (nextrow->>'legacy_group_edit')::boolean <= (prev->>'legacy_group_edit')::boolean and
 (case nextrow->>'visibility' when 'private' then 0 when 'limited' then 1 else 2 end) <=
 (case prev->>'visibility' when 'private' then 0 when 'limited' then 1 else 2 end) then return new; end if;
 if tg_op='UPDATE' and tg_table_name in ('trip_itinerary','trip_bucket_list','trip_photos') and
 (nextrow-'phase1_shared')=(prev-'phase1_shared') and nextrow->>'phase1_shared'='false' then return new; end if;
 if tg_table_name='booking_private_details' and tg_op='UPDATE' and
 (nextrow-array['shared_with','version','updated_at'])=(prev-array['shared_with','version','updated_at']) and
 array(select jsonb_array_elements_text(nextrow->'shared_with')) <@ array(select jsonb_array_elements_text(prev->'shared_with')) then return new; end if;
 -- Resolve optional Phase 2 parents only in the executed branch. Phase 1 must
 -- remain usable before travel_ref_trip or its tables exist.
 if tg_table_name='trip_member_ticket_status' then
  select trip_id into parent from public.trip_itinerary where id=(coalesce(prev,nextrow)->>'itinerary_id')::uuid;
 elsif tg_table_name='flight_segment_passengers' then
  parent=public.travel_ref_trip('flight_segment',(coalesce(prev,nextrow)->>'segment_id')::uuid);
 elsif tg_table_name='lodging_stay_members' then
  parent=public.travel_ref_trip('lodging_stay',(coalesce(prev,nextrow)->>'stay_id')::uuid);
 elsif tg_table_name='wallet_item_holders' then
  parent=public.travel_ref_trip('wallet_item',(coalesce(prev,nextrow)->>'wallet_item_id')::uuid);
 elsif tg_table_name='booking_private_details' then
  parent=public.travel_ref_trip(coalesce(prev,nextrow)->>'ref_type',(coalesce(prev,nextrow)->>'ref_id')::uuid);
 elsif tg_table_name='trips' then parent=(coalesce(prev,nextrow)->>'id')::uuid;
 else parent=(coalesce(prev,nextrow)->>'trip_id')::uuid;
 end if;
 -- FK cascades run after the already-authorized parent DELETE. A missing
 -- parent at nested trigger depth is not a new child write to a closed trip.
 if tg_op='DELETE' and tg_table_name<>'trips' and pg_trigger_depth()>1 and
 not exists(select 1 from public.trips where id=parent) then return old; end if;
 -- Serialize lifecycle transitions against content writes.
 perform 1 from public.trips where id=parent for share;
 allowed=public.app_trip_content_writable(parent,tg_table_name,tg_op);
 if tg_op='UPDATE' and nextrow->>'trip_id' is distinct from prev->>'trip_id' then
  allowed=allowed and public.app_trip_content_writable((nextrow->>'trip_id')::uuid,tg_table_name,tg_op);
 end if;
 if not coalesce(allowed,false) then raise exception 'TRIP_LIFECYCLE_LOCKED' using errcode='42501'; end if;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function app_phase1.content_lifecycle_guard() from public,anon,authenticated;
do $$ declare t text; op text; expr text; begin
 foreach t in array array['trips','trip_itinerary','trip_bucket_list','trip_memos','trip_journals','trip_photos','trip_expenses','trip_accommodations','trip_member_ticket_status'] loop
  execute format('drop trigger if exists phase1_lifecycle on public.%I',t);
  execute format('create trigger phase1_lifecycle before insert or update or delete on public.%I for each row execute function app_phase1.content_lifecycle_guard()',t);
  foreach op in array array['INSERT','UPDATE','DELETE'] loop
   expr:=case when t='trips' and op='INSERT' then 'true' else format('public.app_trip_content_writable(%s,%L,%L)',case when t='trips' then 'id' when t='trip_member_ticket_status' then '(select i.trip_id from public.trip_itinerary i where i.id=itinerary_id)' else 'trip_id' end,t,op) end;
   execute format('drop policy if exists lifecycle_%s on public.%I',lower(op),t);
   execute format('create policy lifecycle_%s on public.%I as restrictive for %s to authenticated %s',lower(op),t,op,
    case when op='INSERT' then 'with check ('||expr||')' when op='UPDATE' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
-- New uploads only. Unknown historical authors stay NULL and cannot be claimed.
alter table public.trip_photos add column if not exists created_by uuid references public.trip_members(id);
grant select(created_by),insert(created_by) on public.trip_photos to authenticated;
create or replace function app_phase1.photo_author_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare trip_cascade boolean;
begin
 if tg_op='INSERT' and current_setting('role',true)='authenticated' then
  if new.created_by is not null and new.created_by<>public.app_current_member_id() then raise exception 'PHOTO_FORBIDDEN' using errcode='42501'; end if;
  new.created_by=public.app_current_member_id();
 elsif tg_op='UPDATE' and (new.created_by is distinct from old.created_by or new.trip_id is distinct from old.trip_id or new.id<>old.id or new.storage_path is distinct from old.storage_path or new.is_storage is distinct from old.is_storage or new.url is distinct from old.url) then
  raise exception 'PHOTO_AUTHOR_IMMUTABLE' using errcode='42501';
 elsif tg_op='DELETE' and current_setting('role',true)='authenticated' then
  -- Parent DELETE already passed organizer and lifecycle authority. Preserve
  -- per-photo unknown-author denial and organizer audit during that FK cascade.
  trip_cascade=pg_trigger_depth()>1 and not exists(select 1 from public.trips where id=old.trip_id);
  if old.created_by is null or (not trip_cascade and
   (public.app_trip_role(old.trip_id) not in ('organizer','participant') or
    (old.created_by<>public.app_current_member_id() and public.app_trip_role(old.trip_id)<>'organizer'))) then
   raise exception 'PHOTO_FORBIDDEN' using errcode='42501';
  end if;
  if old.created_by<>public.app_current_member_id() then perform app_phase1.audit('photo.organizer_deleted','photo',old.id); end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function app_phase1.photo_author_guard() from public,anon,authenticated;
drop trigger if exists phase1_photo_author on public.trip_photos;
create trigger phase1_photo_author before insert or update or delete on public.trip_photos for each row execute function app_phase1.photo_author_guard();
do $$ declare mode text; cmd text; expr text; begin
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['update','delete'] loop
   execute format('drop policy phase1_%s_%s on public.trip_photos',mode,cmd);
   expr:='public.app_trip_role(trip_id) in (''organizer'',''participant'') and created_by is not null and (created_by=public.app_current_member_id() or public.app_trip_role(trip_id)=''organizer'')';
   execute format('create policy phase1_%s_%s on public.trip_photos %s for %s to authenticated using (%s) %s',mode,cmd,
    case when mode='guard' then 'as restrictive' else '' end,cmd,expr,case when cmd='update' then 'with check ('||expr||')' else '' end);
  end loop;
 end loop;
end $$;
-- Expected version is mandatory even for SECURITY DEFINER visibility updates.
create or replace function public.app_set_trip_visibility(p_trip uuid,p_visibility text,p_expected_version integer) returns void
language plpgsql security definer set search_path='' as $$ begin
 if not public.app_can_manage_trip(p_trip) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 if p_visibility is null or p_visibility not in ('private','limited','group_shared') then raise exception 'INVALID_INPUT'; end if;
 update public.trips set visibility=p_visibility where id=p_trip and version=p_expected_version;
 if not found then raise exception 'TRIP_VERSION_CONFLICT' using errcode='40001'; end if;
 perform app_phase1.audit('trip.visibility_changed','trip',p_trip);
end $$;
revoke all on function public.app_set_trip_visibility(uuid,text,integer) from public,anon;
grant execute on function public.app_set_trip_visibility(uuid,text,integer) to authenticated;
-- Old clients must refresh rather than silently overwrite another editor.
create or replace function public.app_set_trip_visibility(p_trip uuid,p_visibility text) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform public.app_set_trip_visibility(p_trip,p_visibility,null);
end $$;
