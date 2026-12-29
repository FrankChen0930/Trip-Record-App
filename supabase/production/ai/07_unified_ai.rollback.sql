-- Roll back 08 first if installed. Never silently widen or revive a grant.
begin;
do $rollback$ declare r record;begin
 if to_regclass('ai_unified.production_v1') is null then return;end if;
 -- Finite old grants retain exact expiry. Infinite new grants cannot be represented by 06.
 -- Refuse rollback until the operator explicitly revokes/removes those new grants.
 if exists(select 1 from ai_connect.grants where not isfinite(expires_at)) then raise exception 'UNIFIED_GRANTS_REQUIRE_MIGRATION_BEFORE_ROLLBACK';end if;
 for r in select * from ai_unified.constraints_baseline where definition like '%operations%' loop
  if exists(select 1 from ai_connect.grants where not operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging','add_expense','get_shared_summary','propose_shared_update']::text[]) then raise exception 'UNIFIED_OPERATIONS_REQUIRE_MIGRATION_BEFORE_ROLLBACK';end if;
 end loop;
 for r in select * from ai_unified.baseline loop
  execute r.definition;execute format('alter function %s owner to %I',r.signature,r.owner);
 end loop;
 alter table ai_connect.grants drop constraint unified_operations;
 for r in select * from ai_unified.constraints_baseline where definition like '%expires_at%' or definition like '%operations%' loop execute format('alter table ai_connect.grants add constraint %I %s',r.conname,r.definition);end loop;
 alter table ai_connect.grants alter column expires_at set default now()+interval '30 days';
 alter table ai_connect.grants drop column write_mode;
 alter table ai_connect.grants drop column unified_activity;
 alter table ai_connect.clients drop column unified_scope_default;
 drop owned by ai_unified_writer cascade;
 drop schema ai_unified cascade;
 drop role ai_unified_writer;
 notify pgrst,'reload schema';
end $rollback$;
commit;
