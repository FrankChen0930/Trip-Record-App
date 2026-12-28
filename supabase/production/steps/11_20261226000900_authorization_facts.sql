-- Production copy. Source: supabase/phase1/20261226000900_authorization_facts.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- Caller-scoped facts, not raw trip contents. Required because raw trips RLS excludes spectators.

create or replace function public.app_trip_authorization_facts(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not public.app_can_read_trip(p_trip) then return null; end if;
 return (select jsonb_build_object('id',t.id,'groupId',t.group_id,'visibility',t.visibility,
  -- Never expose another person's organizer ID merely to authorize a summary read.
  'organizerMemberId',case when t.organizer_member_id=public.app_current_member_id() then t.organizer_member_id else null end,
  'participants',coalesce((select jsonb_agg(jsonb_build_object('tripId',p.trip_id,'memberId',p.member_id,'kind',p.kind)) from public.trip_participants p where p.trip_id=t.id and p.member_id=public.app_current_member_id()),'[]'))
 from public.trips t where t.id=p_trip and t.group_id is not null);
end $$;
revoke all on function public.app_trip_authorization_facts(uuid) from public,anon,authenticated;
grant execute on function public.app_trip_authorization_facts(uuid) to authenticated;
