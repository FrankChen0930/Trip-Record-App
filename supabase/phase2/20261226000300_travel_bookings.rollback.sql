-- DRAFT rollback: removes only Phase 2 travel objects; legacy accommodations/hotfix untouched.
begin;
drop view public.travel_preparation_status;
drop table public.booking_private_details;
drop table public.wallet_item_holders;
drop table public.wallet_items;
drop table public.transport_segments;
drop table public.lodging_stay_members;
drop table public.lodging_stays;
drop table public.flight_segment_passengers;
drop table public.flight_segments;
drop function public.travel_guard_update();
drop function public.travel_validate();
drop function public.travel_ref_trip(text,uuid);
drop function public.travel_wallet_read(uuid);
drop function public.travel_can_read_private(uuid);
drop function public.travel_can_read(uuid);
drop function public.travel_can_edit(uuid);
commit;
