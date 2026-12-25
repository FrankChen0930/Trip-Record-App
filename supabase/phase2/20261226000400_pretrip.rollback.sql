-- Safety rollback: preserve independent plans/snapshots/relations; lock new RPC.
-- Keep candidate delete guard, activity-only draft reads and active-plan shared projection.
-- Never flatten draft rows into the formal itinerary or discard private data.
begin;
revoke execute on function public.app_pretrip_write(uuid,text,jsonb,integer) from authenticated;
create or replace function app_pretrip.candidate_allowed(p_trip uuid,p_category text) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_can_edit_trip(p_trip) and p_category='attraction'
$$;
commit;
