-- LOCAL ONLY. Fail closed; retain payment evidence, FX targets and unique expense links.
-- Reapply this batch's forward SQL to explicitly restore the reviewed RPC grants.
-- The expense-link, currency and lifecycle guards remain installed throughout.
begin;
revoke all on public.booking_payment_events,public.travel_timeline_refs from public,anon,authenticated;
grant select on public.booking_payment_events,public.travel_timeline_refs to authenticated;
revoke all on function public.app_decide_booking_payment(uuid,text),
 public.app_record_booking_payment(uuid,uuid,text,uuid,text,bigint,text,bigint,uuid,uuid[],numeric),
 public.app_travel_booking_members(text,uuid),
 public.app_save_travel_booking(text,uuid,int,jsonb,uuid[]) from public,anon,authenticated;
commit;
