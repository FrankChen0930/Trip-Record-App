-- Disable AI writes first and back up ai_create. Business rows and receipts in the backup survive.
-- Expanded/future grants are revoked; legacy explicit grants remain usable.
begin;
do $rollback$ begin
 if to_regnamespace('ai_create') is null then return;end if;
 execute $remove$
-- FORCE RLS otherwise hides other users' incompatible rows from a non-BYPASSRLS
-- migration owner. DDL holds exclusive locks until commit; restore FORCE before commit.
alter table ai_connect.grants no force row level security;
alter table ai_connect.codes no force row level security;
alter table ai_connect.tokens no force row level security;
alter table ai_connect.proposals no force row level security;
update ai_connect.grants set revoked_at=coalesce(revoked_at,now()) where grant_mode<>'trips' or cardinality(excluded_trip_ids)>0 or cardinality(trip_ids)=0 or not operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']::text[];
-- Remove incompatible authorization records after backup; business rows remain.
delete from ai_connect.tokens where grant_id in(select id from ai_connect.grants where cardinality(trip_ids)=0 or not operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']::text[]);
delete from ai_connect.codes where grant_id in(select id from ai_connect.grants where cardinality(trip_ids)=0 or not operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']::text[]);
drop function public.ai_create_proposal(text,uuid,uuid,text,jsonb,text,integer,uuid);
drop table ai_create.proposals;
delete from ai_connect.proposals where grant_id in(select id from ai_connect.grants where cardinality(trip_ids)=0 or not operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']::text[]);
delete from ai_connect.grants where cardinality(trip_ids)=0 or not operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']::text[];
update ai_connect.grants set version=1,revoked_at=case when revoked_at='infinity'::timestamptz then now() else revoked_at end;
alter table ai_connect.grants force row level security;
alter table ai_connect.codes force row level security;
alter table ai_connect.tokens force row level security;
alter table ai_connect.proposals force row level security;
do $$ declare f record; a record; restored integer[]; progressed boolean; owner_can_create boolean; migration_role text:=current_user; begin
 for f in select * from ai_create.function_baseline loop
  execute f.definition;
  -- Non-superuser migration owners must temporarily allow ALTER OWNER's target
  -- to create in public. Preserve any CREATE privilege it already had.
  owner_can_create:=has_schema_privilege(f.owner,'public','CREATE');
  if not owner_can_create then execute format('grant create on schema public to %I',f.owner); end if;
  execute format('alter function %s owner to %I',f.signature,f.owner);
  if not owner_can_create then execute format('revoke create on schema public from %I',f.owner); end if;
  for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid=f.signature::regprocedure),acldefault('f',(select proowner from pg_proc where oid=f.signature::regprocedure)))) loop
   execute format('revoke all on function %s from %s cascade',f.signature,case when a.grantee=0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end);
  end loop;
  -- Restore roots before delegated grants, using the saved grantor for each edge.
  restored:='{}';
  loop
   progressed:=false;
   for a in select * from aclexplode(f.acl) with ordinality where ordinality<>all(restored) loop
    if pg_get_userbyid(a.grantor)=f.owner or has_function_privilege(a.grantor,f.signature,'EXECUTE WITH GRANT OPTION') then
     execute format('set local role %I',pg_get_userbyid(a.grantor));
     execute format('grant %s on function %s to %s%s',a.privilege_type,f.signature,case when a.grantee=0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end,case when a.is_grantable then ' with grant option' else '' end);
     execute format('set local role %I',migration_role);
     restored:=array_append(restored,a.ordinality::integer);progressed:=true;
    end if;
   end loop;
   exit when cardinality(restored)=coalesce(cardinality(f.acl),0);
   if not progressed then raise exception 'AI_ROLLBACK_ACL_DEPENDENCY: %',f.signature; end if;
  end loop;
 end loop;
end $$;

drop function public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text,text,uuid[]);
drop function public.ai_connect_adjust(uuid,uuid[],uuid[]);
do $$ declare expr text;begin select expression into expr from ai_create.policy_baseline;execute 'alter policy proposal_insert on ai_connect.proposals with check ('||expr||')';end $$;
drop function public.ai_connect_effective_trips(uuid);
alter table ai_connect.grants drop constraint ai_create_trips,drop constraint ai_create_operations,drop constraint ai_create_version;
alter table ai_connect.grants drop column grant_mode,drop column excluded_trip_ids;
do $$ declare c record;begin
 for c in select * from ai_create.constraint_baseline where not exists(select 1 from pg_constraint where conrelid='ai_connect.grants'::regclass and conname=ai_create.constraint_baseline.conname) loop
 execute format('alter table ai_connect.grants add constraint %I %s',c.conname,c.definition);end loop;
end $$;
alter policy broker_grants on ai_connect.grants with check(revoked_at is not null);
alter policy grant_revoke on ai_connect.grants with check(user_id=auth.uid() and revoked_at is not null);
grant insert on ai_connect.grants,ai_connect.codes to authenticated;
do $$ declare def text;begin select definition into def from ai_create.trip_guard_baseline;execute def;end $$;
drop function public.ai_connect_activate(text);
drop owned by ai_connect_activator;
drop role ai_connect_activator;
drop schema ai_create cascade;
drop owned by ai_create_writer;
drop role ai_create_writer;
notify pgrst,'reload schema';
$remove$;
end $rollback$;
commit;
