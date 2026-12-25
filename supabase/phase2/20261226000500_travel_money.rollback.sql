-- LOCAL ONLY. Export synthetic rehearsal evidence before rollback; removes new payment links/data.
begin;
drop function public.app_decide_booking_payment(uuid,text);
drop function public.app_record_booking_payment(uuid,uuid,text,uuid,text,bigint,text,bigint,uuid,uuid[],numeric);
drop function public.app_travel_booking_members(text,uuid);
drop function public.app_save_travel_booking(text,uuid,int,jsonb,uuid[]);
drop trigger travel_payment_expense on public.trip_expenses;
drop function public.travel_payment_expense_guard();
alter table public.trip_expenses drop column payment_event_id;
drop table public.booking_payment_events;
drop table public.travel_timeline_refs;
commit;
