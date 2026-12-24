\set ON_ERROR_STOP on
-- Defense in depth: sanitize expressions before they leave PostgreSQL.
CREATE OR REPLACE FUNCTION pg_temp.drill_expression(v text, is_default boolean) RETURNS text
LANGUAGE plpgsql AS $expr$
DECLARE literal text;
BEGIN
 IF v IS NULL THEN RETURN NULL; END IF;
 IF length(v)>2048 OR v ~* '(@|://|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})' THEN RETURN 'redacted'; END IF;
 IF is_default THEN
  IF v ~ $re$^(now\(\)|gen_random_uuid\(\)|uuid_generate_v4\(\)|true|false|[+-]?[0-9]+(\.[0-9]+)?|'[A-Za-z0-9_ -]{0,32}'(::(text|character varying))?)$$re$ THEN RETURN v; END IF;
  RETURN 'redacted';
 END IF;
 FOR literal IN SELECT (regexp_matches(v, $re$'((?:[^']|'')*)'$re$, 'g'))[1] LOOP
  IF literal !~ '^[A-Za-z0-9_ -]{0,32}$' THEN RETURN 'redacted'; END IF;
 END LOOP;
 RETURN v;
END $expr$;
-- Only catalog metadata and aggregates leave the container. Never SELECT row values.
CREATE OR REPLACE FUNCTION pg_temp.drill_metrics() RETURNS jsonb LANGUAGE plpgsql AS $body$
DECLARE
 result jsonb := '{}'::jsonb; tables jsonb := '[]'; fks jsonb := '[]'; seqs jsonb := '[]';
 r record; n bigint; maximum numeric; position numeric; cols text; nonnull text; anynonnull text;
 fingerprint text; grants jsonb; fkcondition text;
BEGIN
 FOR r IN SELECT c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname LOOP
  EXECUTE format('SELECT count(*) FROM public.%I',r.relname) INTO n;
  SELECT 'h_'||md5(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text,',' ORDER BY a.attnum)) INTO fingerprint FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped;
  SELECT coalesce(jsonb_agg(jsonb_build_object('role',lower(x.role),'privilege',lower(x.privilege_type),'grantable',x.is_grantable) ORDER BY x.role,x.privilege_type),'[]') INTO grants FROM (
   SELECT CASE WHEN acl.grantee=0 THEN 'public' ELSE pg_get_userbyid(acl.grantee) END role,acl.privilege_type,acl.is_grantable
   FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl WHERE c.oid=r.oid
  ) x WHERE x.role IN ('anon','authenticated','service_role','public');
  tables := tables || jsonb_build_array(jsonb_build_object('schema','public','name',r.relname,'rows',n,'columns',(SELECT count(*) FROM pg_attribute WHERE attrelid=r.oid AND attnum>0 AND NOT attisdropped),'fingerprint',fingerprint,'rls_enabled',r.relrowsecurity,'rls_forced',r.relforcerowsecurity,'grants',grants));
 END LOOP;
 FOR r IN SELECT c.*, t.relname, ns.nspname, rt.relname ref_table, rn.nspname ref_schema FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=t.relnamespace JOIN pg_class rt ON rt.oid=c.confrelid JOIN pg_namespace rn ON rn.oid=rt.relnamespace WHERE c.contype='f' AND ns.nspname='public' LOOP
  SELECT string_agg(format('p.%I = c.%I',b.attname,a.attname),' AND ' ORDER BY k.ord),string_agg(format('c.%I IS NOT NULL',a.attname),' AND ' ORDER BY k.ord),string_agg(format('c.%I IS NOT NULL',a.attname),' OR ' ORDER BY k.ord) INTO cols,nonnull,anynonnull
  FROM unnest(r.conkey,r.confkey) WITH ORDINALITY k(ca,pa,ord) JOIN pg_attribute a ON a.attrelid=r.conrelid AND a.attnum=k.ca JOIN pg_attribute b ON b.attrelid=r.confrelid AND b.attnum=k.pa;
  fkcondition := format('NOT EXISTS (SELECT 1 FROM %I.%I p WHERE %s)',r.ref_schema,r.ref_table,cols);
  IF r.confmatchtype='f' THEN fkcondition := '('||anynonnull||') AND (NOT ('||nonnull||') OR '||fkcondition||')';
  ELSE fkcondition := '('||nonnull||') AND '||fkcondition; END IF;
  EXECUTE format('SELECT count(*) FROM %I.%I c WHERE %s',r.nspname,r.relname,fkcondition) INTO n;
  fks := fks || jsonb_build_array(jsonb_build_object('schema',r.nspname,'table',r.relname,'name',r.conname,'ref_schema',r.ref_schema,'ref_table',r.ref_table,'validated',r.convalidated,'orphan_rows',n));
 END LOOP;
 FOR r IN SELECT s.oid,s.relname,ns.nspname,t.relname owner_table,tn.nspname owner_schema,a.attname owner_column FROM pg_class s JOIN pg_namespace ns ON ns.oid=s.relnamespace
 LEFT JOIN pg_depend d ON d.objid=s.oid AND d.classid='pg_class'::regclass AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i')
 LEFT JOIN pg_class t ON t.oid=d.refobjid LEFT JOIN pg_namespace tn ON tn.oid=t.relnamespace LEFT JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid WHERE s.relkind='S' AND ns.nspname='public' LOOP
  position:=NULL; maximum:=NULL;
  EXECUTE format('SELECT last_value FROM %I.%I',r.nspname,r.relname) INTO position;
  IF r.owner_table IS NOT NULL THEN EXECUTE format('SELECT max(%I) FROM %I.%I',r.owner_column,r.owner_schema,r.owner_table) INTO maximum; END IF;
  -- Do not disclose last_value/max: only the boolean comparison is exported.
  seqs := seqs || jsonb_build_array(jsonb_build_object('schema',r.nspname,'name',r.relname,'owned',r.owner_table IS NOT NULL,'position_ok',r.owner_table IS NOT NULL AND (maximum IS NULL OR position>=maximum)));
 END LOOP;
 result := jsonb_build_object('tables',tables,'foreign_keys',fks,'foreign_key_count',jsonb_array_length(fks),'sequences',seqs,'sequence_count',jsonb_array_length(seqs),
 'primary_keys',(SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='p'),
 'unique_constraints',(SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='u'),
 'check_constraints',(SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='c'),
 'unvalidated_constraints',(SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated),
 'indexes',(SELECT count(*) FROM pg_indexes WHERE schemaname='public'),
 'invalid_indexes',(SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid WHERE c.relnamespace='public'::regnamespace AND (NOT i.indisvalid OR NOT i.indisready)),
 'routines',(SELECT coalesce(jsonb_agg(x ORDER BY x.schema),'[]') FROM (SELECT n.nspname schema,count(*) FILTER(WHERE p.prokind<>'p') functions,count(*) FILTER(WHERE p.prokind='p') procedures,count(*) FILTER(WHERE p.prosecdef) security_definer FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','auth','storage','extensions','realtime','graphql_public') GROUP BY n.nspname) x),
 'triggers',(SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal),
 'policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public'),
 'extensions',(SELECT coalesce(jsonb_agg(replace(extname,'-','_') ORDER BY extname),'[]') FROM pg_extension),
 'unavailable_prerequisite_extensions',(SELECT count(*) FROM (VALUES ('pgcrypto'),('uuid-ossp')) e(name) WHERE NOT EXISTS (SELECT FROM pg_available_extensions a WHERE a.name=e.name)),
 'external_function_references',(SELECT count(*) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind IN ('f','p') AND lower(p.prosrc) ~ '"?(auth|storage)"?[[:space:]]*[.]'),
 'external_fk_references',(SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid=c.confrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE c.connamespace='public'::regnamespace AND c.contype='f' AND n.nspname IN ('auth','storage'))
 );
 IF current_setting('drill.include_schema_catalog',true) = 'on' THEN
  result := result || jsonb_build_object('schema_catalog',(
   SELECT coalesce(jsonb_agg(jsonb_build_object('name',c.relname,
    'columns',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',a.attname,'format_type',format_type(a.atttypid,a.atttypmod),
     'not_null',a.attnotnull,'has_default',d.oid IS NOT NULL,
     'default_expression',pg_temp.drill_expression(pg_get_expr(d.adbin,d.adrelid),true)) ORDER BY a.attnum),'[]')
     FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
     WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
    'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',x.conname,'definition',pg_temp.drill_expression(pg_get_constraintdef(x.oid),false)) ORDER BY x.conname),'[]') FROM pg_constraint x WHERE x.conrelid=c.oid),
    'indexes',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',x.indexname,'definition',pg_temp.drill_expression(x.indexdef,false)) ORDER BY x.indexname),'[]') FROM pg_indexes x WHERE x.schemaname='public' AND x.tablename=c.relname),
    'column_privileges',(SELECT coalesce(jsonb_agg(jsonb_build_object('role',lower(x.grantee),'privilege',lower(x.privilege_type),'columns',x.n,'grantable_columns',x.g) ORDER BY x.grantee,x.privilege_type),'[]') FROM (
     SELECT grantee,privilege_type,count(*) n,count(*) FILTER(WHERE is_grantable='YES') g
     FROM information_schema.column_privileges WHERE table_schema='public' AND table_name=c.relname AND grantee IN ('anon','authenticated','service_role','PUBLIC') GROUP BY grantee,privilege_type) x)
    ) ORDER BY c.relname),'[]') FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
  ));
 END IF;
 RETURN result;
END $body$;
SELECT pg_temp.drill_metrics();
