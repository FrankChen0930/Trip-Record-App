-- Disable AI flags and back up AI schemas first. Preserve business rows and ledger.
begin;
do $rollback$ begin
 if to_regnamespace('ai_ops_p4b3') is null then return; end if;
 execute $remove$
do $$ declare f record; a record; restored integer[]; progressed boolean; owner_can_create boolean; migration_role text:=current_user; begin
 for f in select * from ai_ops_p4b3.function_baseline loop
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
drop function public.ai_ops_p4b3_draft(uuid,text,uuid,jsonb);
drop schema ai_ops_p4b3 cascade;
drop owned by ai_ops_p4b3_writer;
drop role ai_ops_p4b3_writer;
notify pgrst,'reload schema';
$remove$;
end $rollback$;
commit;
