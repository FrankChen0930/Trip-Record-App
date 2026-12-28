-- Fresh disposable restore target only; never move an existing extension.
begin;
create schema if not exists extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
do $$
begin
  if (select count(*) from pg_extension e join pg_namespace n on n.oid=e.extnamespace
      where (e.extname in ('uuid-ossp','pgcrypto') and n.nspname='extensions')
         or (e.extname='plpgsql' and n.nspname='pg_catalog')) <> 3
     or to_regprocedure('extensions.uuid_generate_v4()') is null
     or to_regprocedure('extensions.gen_random_uuid()') is null
     or to_regprocedure('extensions.digest(bytea,text)') is null then
    raise exception 'RESTORE_PREREQUISITES_MISMATCH';
  end if;
end $$;
commit;
