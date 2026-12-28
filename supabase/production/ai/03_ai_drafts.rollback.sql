-- Disable AI flags and back up AI schemas first. Preserve business rows and ledger.
begin;
do $rollback$ begin
 if to_regnamespace('ai_ops_p4b3') is null then return; end if;
 execute $remove$
do $$ declare f record; a record; begin
 for f in select * from ai_ops_p4b3.function_baseline loop
  execute f.definition;
  execute format('alter function %s owner to %I',f.signature,f.owner);
  for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid=f.signature::regprocedure),acldefault('f',(select proowner from pg_proc where oid=f.signature::regprocedure)))) loop
   execute format('revoke all on function %s from %s',f.signature,case when a.grantee=0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end);
  end loop;
  for a in select * from aclexplode(f.acl) loop
   execute format('grant %s on function %s to %s%s',a.privilege_type,f.signature,case when a.grantee=0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end,case when a.is_grantable then ' with grant option' else '' end);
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
