-- Production copy. Source: supabase/hotfix/20261225000600_ticket_status_unique.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Owner-run draft. No data repair; blocks concurrent writes during precheck/index creation.

lock table public.trip_member_ticket_status in share row exclusive mode;
do $$ declare duplicate_groups bigint; begin
 select count(*) into duplicate_groups from (select 1 from public.trip_member_ticket_status
 where itinerary_id is not null group by itinerary_id,member_name having count(*)>1) d;
 if duplicate_groups>0 then raise exception 'TICKET_PAIR_DUPLICATES: %',duplicate_groups; end if;
end $$;
create unique index hotfix_ticket_status_pair_unique on public.trip_member_ticket_status(itinerary_id,member_name);
