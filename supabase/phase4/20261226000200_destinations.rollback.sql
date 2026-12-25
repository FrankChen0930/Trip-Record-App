-- Retain settings/segments for re-enabling; do not rewrite trip dates or itinerary times.
begin;
revoke all on function public.app_destination_candidate(uuid,integer,jsonb,text) from public,anon,authenticated;
update app_destinations.state set enabled=false;
revoke all on function public.app_destinations_read(uuid),public.app_destinations_write(uuid,integer,boolean,jsonb) from public,anon,authenticated;
commit;
