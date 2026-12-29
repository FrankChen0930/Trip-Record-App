begin;
do $migration$ begin
 if to_regnamespace('app_mates') is null then return; end if;
 execute $uninstall$
drop function if exists public.app_mates_shared_summary(uuid,uuid);
drop function if exists public.app_mates_propose(uuid,uuid,integer,uuid,jsonb,uuid);
drop function if exists public.app_mates_proposal(uuid,uuid,text);
do $$ declare r record; begin
 for r in select definition from app_mates.routine_baseline loop execute r.definition; end loop;
end $$;
update ai_connect.grants set revoked_at=coalesce(revoked_at,clock_timestamp()),operations=case when cardinality(array_remove(array_remove(operations,'get_shared_summary'),'propose_shared_update'))=0 then array['list_trips']::text[] else array_remove(array_remove(operations,'get_shared_summary'),'propose_shared_update') end
where operations && array['get_shared_summary','propose_shared_update']::text[];
alter table ai_connect.grants drop constraint ai_create_operations;
alter table ai_connect.grants add constraint ai_create_operations check(cardinality(operations) between 1 and 13 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging','add_expense']::text[]);
-- Accepted memberships/receipts intentionally survive rollback. No private booking is modified.
drop function if exists public.app_mates_read(uuid);
drop function if exists public.app_mates_write(uuid,uuid,integer,uuid,text,jsonb,boolean);
drop function if exists public.app_mates_planner(uuid,uuid,integer,uuid);
drop function if exists public.app_mates_undo(uuid,uuid,uuid);
drop function if exists public.app_mates_share(uuid,text,uuid,uuid,jsonb);
drop function if exists public.app_mates_invite(uuid);
drop function if exists public.app_mates_revoke_invite(uuid);
drop function if exists public.app_mates_accept(text);
-- Prevent leftover links from admitting anyone through another invitation endpoint.
update public.invitations set revoked_at=coalesce(revoked_at,clock_timestamp()) where id in(select id from app_mates.invites);
drop schema app_mates cascade;
$uninstall$;
end $migration$;
commit;
