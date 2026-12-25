import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable, Writable } from 'node:stream';
// @ts-expect-error runtime JS module
import { inspectAndDrain } from './stream.mjs';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
// JS modules are executed directly by Node's test runner.
// @ts-expect-error no declaration needed for this runtime module
import { sanitize, errorClassifier, buildReport, TABLES, markdown } from './report.mjs';
// @ts-expect-error runtime JS module
import { waitForPostgres, classifyReadiness, diagnosticSummary, sanitizeDiagnosticText } from './readiness.mjs';
type Metrics = { tables: {name: string; rows: number; fingerprint: string; rls_enabled: boolean}[]; primary_keys: number; invalid_indexes: number; foreign_keys: {name: string; validated: boolean; orphan_rows: number}[]; external_fk_references: number; sequences: {position_ok: boolean}[] };
const file = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

test('sanitizer recursively drops every unsupported value and unsafe key', () => {
  const clean = sanitize({ rows: 543, rls: false, object: 'public.trips',
    secret: 'alice@example.test', uuid: '00000000-0000-4000-8000-000000000001',
    sql: 'COPY public.trips FROM stdin;', path: '/tmp/plain.dump', hash: '9abcdef',
    nan: NaN, inf: Infinity, nil: null, undefined, fn: () => 1,
    nested: [{ ok: 'trip_photos', bad: 'SECRET PIN 1234' }, 'two words', 3],
    'unsafe key': 'valid', constructor: 'valid' });
  assert.deepEqual(clean, { rows: 543, rls: false, object: 'public.trips', nested: [{ok:'trip_photos'},3] });
  const rendered = markdown(clean);
  assert.doesNotMatch(rendered, /alice|SECRET|COPY|plain.dump/);
});

test('stderr classification counts errors without retaining SQL or values', () => {
  const parser = errorClassifier();
  const stderr = `pg_restore: creating TABLE "public.trips"
pg_restore: from TOC entry 12; 1259 456 TABLE trips postgres
pg_restore: error: could not execute query: ERROR: role "missing_owner" does not exist
Command was: ALTER TABLE public.trips OWNER TO missing_owner;
pg_restore: from TOC entry 13; 2606 789 FK CONSTRAINT trip_members_user_id_fkey postgres
pg_restore: error: could not execute query: ERROR: insert or update violates foreign key constraint
DETAIL: Key (user_id)=(SECRET_UUID) is not present in table users.
pg_restore: from TOC entry 14; 0 0 EXTENSION unavailable postgres
pg_restore: error: extension "unavailable" is not available
pg_restore: error: permission denied for schema public
pg_restore: warning: errors ignored on restore: 4
`;
  for (let i=0;i<stderr.length;i+=17) parser.feed(stderr.slice(i,i+17));
  const result = parser.finish();
  assert.equal(result.error_count,4);
  assert.deepEqual(result.groups.map((g: {error_class: string})=>g.error_class), ['owner','constraint','extension_missing','acl']);
  assert.equal(result.groups[0].schema,'public');
  assert.equal(result.groups[1].name,'trip_members_user_id_fkey');
  assert.doesNotMatch(JSON.stringify(result),/SECRET_UUID|missing_owner|ALTER|DETAIL/);
});

test('compose and runner enforce project isolation and bounded resources', async () => {
  const compose = await file('../../docker/drill/compose.yaml');
  assert.doesNotMatch(compose,/^\s*ports:|privileged:|docker\.sock|restart:\s*(always|unless-stopped)/m);
  for (const pattern of [/name: trip-record-drill/, /restart: "no"/, /mem_limit: 2g/, /memswap_limit: 2g/, /cpus: 2/, /pids_limit: 512/, /read_only: true/, /cap_drop: \[ALL\]/, /no-new-privileges:true/, /internal: true/, /max-size: 10m/, /max-file: "2"/, /size=1g/, /shm_size: 128m/, /PGDATA: \/var\/lib\/postgresql\/data\s*\n/, /cap_add: \[CHOWN, SETUID, SETGID, FOWNER, DAC_OVERRIDE\]/, /log_min_messages=warning/, /log_error_verbosity=terse/, /log_statement=none/, /log_min_error_statement=panic/, /log_line_prefix=/, /listen_addresses=/]) assert.match(compose,pattern);
  const pgdata = /PGDATA: (\S+)/.exec(compose)![1];
  const dataMount = new RegExp(`- ${pgdata}:rw,size=(\\d+)g,mode=0700`).exec(compose);
  assert.ok(dataMount,'PGDATA must be the tmpfs mount point');
  const memoryGiB = Number(/mem_limit: (\d+)g/.exec(compose)![1]);
  assert.ok(Number(dataMount[1]) <= memoryGiB,'data tmpfs must fit within memory');
  const shell = await file('./drill.sh');
  const runner = await file('./runner.mjs');
  for (const source of [shell,runner]) {
    assert.doesNotMatch(source,/system\s+prune|--privileged|docker\.sock|\bcat\b.*decrypt|(?:writeFile|output).*plaintext\.dump/);
  }
  assert.match(runner,/pg_restore.*--verbose/);
  assert.match(runner,/--no-owner','--no-acl/);
  assert.doesNotMatch(runner,/--exit-on-error/);
  assert.match(runner,/checkDumpChecksum/);
  assert.match(runner,/--env-file/);
  assert.match(shell,/--env-file \/dev\/null/);
  assert.match(runner,/--passphrase-fd','3'/);
  assert.match(runner,/compose\('down','-v','--remove-orphans'\)/);
});

test('verification SQL executes on fixture; checks FKs, sequences, indexes, fingerprints and RLS', async () => {
  const db = new PGlite({ extensions: { uuid_ossp } });
  try {
    const prereq = (await file('./prerequisites.sql')).replace(/^\\.*$/gm,'');
    await db.exec(prereq);
    await db.exec(await file('../../supabase/migrations/20261224000000_baseline_inferred.sql'));
    await db.exec(await file('../../supabase/seed.sql'));
    const query = (await file('./verify.sql')).replace(/^\\.*$/gm,'');
    const measure = async () => {
      const results = await db.exec(query);
      return (results.at(-1)!.rows[0] as {drill_metrics: Record<string, unknown>}).drill_metrics;
    };
    const metrics = await measure() as Metrics;
    assert.equal(metrics.tables.length,13);
    assert.equal(metrics.primary_keys,13);
    assert.equal(metrics.invalid_indexes,0);
    assert.equal(metrics.foreign_keys.every((f)=>f.validated && f.orphan_rows===0),true);
    assert.equal(metrics.external_fk_references,1);
    assert.equal(metrics.tables.every((t)=>/^h_[a-f0-9]{32}$/.test(t.fingerprint) && !t.rls_enabled),true);
    const baseline = Object.fromEntries(metrics.tables.map((t)=>[t.name,t.rows]));
    const errors = {error_count:0,groups:[]};
    const report = buildReport('faithful',metrics,errors,{decrypt:0,restore:0},baseline,metrics);
    assert.equal(report.verdicts.data_restore,'pass');
    assert.equal(report.verdicts.schema_objects,'pass');
    assert.equal(report.verdicts.permissions_acl,'pass');
    assert.equal(report.verdicts.app_usability,'not_verified');
    const changed = structuredClone(metrics);
    changed.tables[0].fingerprint='h_changed';
    assert.equal(buildReport('faithful',changed,errors,{decrypt:0,restore:0},baseline,metrics).verdicts.schema_objects,'fail');
    assert.equal(buildReport('faithful',metrics,{error_count:1,groups:[{error_class:'owner'}]},{decrypt:0,restore:1},baseline).verdicts.permissions_acl,'fail');
    assert.equal(buildReport('faithful',metrics,{error_count:1,groups:[{error_class:'owner'}]},{decrypt:0,restore:1},baseline).verdicts.data_restore,'pass');
    assert.equal(buildReport('faithful',metrics,{error_count:1,groups:[{error_class:'data'}]},{decrypt:0,restore:1},baseline).verdicts.data_restore,'fail');
    assert.equal(buildReport('compatibility',metrics,errors,{decrypt:0,restore:0},baseline).verdicts.permissions_acl,'not_verified');
    assert.equal(buildReport('faithful',metrics,errors,{decrypt:2,restore:0},baseline).verdicts.data_restore,'fail');
    assert.equal(buildReport('faithful',metrics,errors,{decrypt:0,restore:0,pipes_ok:false},baseline).verdicts.data_restore,'fail');
    assert.equal(buildReport('faithful',metrics,errors,{decrypt:0,restore:0}).verdicts.data_restore,'fail');
    assert.equal(TABLES.every((t: string)=>t in baseline),true);
    // NULL FK components are allowed, orphan rows are counted without exporting IDs.
    await db.exec(`ALTER TABLE public.trip_members DROP CONSTRAINT trip_members_user_id_fkey;
      UPDATE public.trip_members SET user_id='00000000-0000-4000-8000-000000009999' WHERE user_id IS NOT NULL;
      ALTER TABLE public.trip_members ADD CONSTRAINT test_fk FOREIGN KEY(user_id) REFERENCES auth.users(id) NOT VALID;
      ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
      CREATE TABLE public.test_parent(a integer,b integer,PRIMARY KEY(a,b));
      CREATE TABLE public.test_child(a integer,b integer);
      INSERT INTO public.test_child VALUES (NULL,NULL),(1,NULL),(1,2);
      ALTER TABLE public.test_child ADD CONSTRAINT full_fk FOREIGN KEY(a,b) REFERENCES public.test_parent(a,b) MATCH FULL NOT VALID;
      CREATE SEQUENCE public.test_sequence;
      ALTER SEQUENCE public.test_sequence OWNED BY public.trip_itinerary.day;`);
    const dirty = await measure() as Metrics;
    assert.equal(dirty.foreign_keys.find((f)=>f.name==='test_fk')!.orphan_rows,2);
    assert.equal(dirty.foreign_keys.find((f)=>f.name==='test_fk')!.validated,false);
    assert.equal(dirty.sequences[0].position_ok,false);
    assert.equal(dirty.foreign_keys.find(f=>f.name==='full_fk')!.orphan_rows,2);
    assert.equal(dirty.tables.find(t=>t.name==='trips')!.rls_enabled,true);
    await db.exec("SELECT setval('public.test_sequence',999);");
    assert.equal((await measure() as Metrics).sequences[0].position_ok,true);
    assert.equal(buildReport('faithful',dirty,errors,{decrypt:0,restore:0},baseline).verdicts.schema_objects,'fail');
  } finally {await db.close();}
});


test('TOC inspection drains the full stream after an early reader close', async () => {
  let chunks=0;
  async function* plaintext() {
    for(let i=0;i<100;i++) {chunks++;yield Buffer.alloc(32768,0);}
  }
  const earlyReader=new Writable({write(_chunk,_encoding,done) {
    this.destroy();done(new Error('synthetic early reader close'));
  }});
  await inspectAndDrain(Readable.from(plaintext()),earlyReader);
  assert.equal(chunks,100);
  async function* brokenDecrypt() {yield Buffer.from('synthetic');throw new Error('synthetic integrity failure');}
  const reader=new Writable({write(_chunk,_encoding,done){done();}});
  await assert.rejects(inspectAndDrain(Readable.from(brokenDecrypt()),reader),/synthetic integrity failure/);
});


type FakeOptions = { state?: Record<string, unknown>; probes?: number[]; final?: number[]; inspectStatus?: number; queryStatus?: number };
async function fakeReadiness(options: FakeOptions = {}) {
  let clock = 0, probes = 0, queries = 0, inspections = 0, finals = 0;
  const calls: string[][] = [];
  const result = await waitForPostgres({container:'abc123',now:()=>clock,timeoutMs:9000,
    sleep:async (ms: number)=>{clock+=ms;},
    docker:async (args: string[])=>{
      calls.push(args);
      if(args[0]==='inspect') {
        inspections++;
        return {status:options.inspectStatus ?? 0,output:JSON.stringify(options.state ?? {Status:'running',Running:true,OOMKilled:false})};
      }
      if(args.includes('sh')) return {status:options.final?.[finals++] ?? 0,output:''};
      if(args.includes('pg_isready')) return {status:options.probes?.[probes++] ?? 0,output:''};
      if(args.includes('psql')) {queries++;return {status:options.queryStatus ?? 0,output:'1\n'};}
      throw new Error('unexpected fake command');
    }});
  return {result,clock,probes,queries,inspections,calls};
}

test('readiness fails fast on exited, dead, restarting and OOM containers', async () => {
  for(const Status of ['exited','dead','restarting']) {
    const r=await fakeReadiness({state:{Status,Running:false,ExitCode:1}});
    assert.equal(r.result.category,'CONTAINER_EXITED');
    assert.equal(r.inspections,1);assert.equal(r.clock,0);assert.equal(r.probes,0);
  }
  assert.equal((await fakeReadiness({state:{Status:'exited',Running:false,OOMKilled:true}})).result.category,'OOM_KILLED');
});

test('readiness waits for final PID 1 and consecutive successes plus select 1', async () => {
  const r=await fakeReadiness({final:[1,1,0,0,0,0],probes:[0,2,0,0]});
  assert.equal(r.result.category,'READY');
  assert.equal(r.probes,4);assert.equal(r.inspections,6);assert.equal(r.queries,1);
  for(const args of r.calls.filter(a=>a.includes('pg_isready'))) {
    assert.deepEqual(args,['exec','-u','postgres','abc123','pg_isready','-h','/var/run/postgresql','-U','postgres','-d','postgres','-q']);
  }
  const failedQuery=await fakeReadiness({queryStatus:1});
  assert.equal(failedQuery.result.category,'TIMEOUT_RUNNING');
  assert.equal(failedQuery.clock,9000);
});

test('readiness distinguishes exec failure, pg_isready statuses and bounded running timeout', async () => {
  for(const status of [125,126,127,137]) {
    assert.equal((await fakeReadiness({probes:[status]})).result.category,'EXEC_FAILED');
  }
  assert.equal((await fakeReadiness({inspectStatus:1})).result.category,'EXEC_FAILED');
  const broken = await waitForPostgres({container:'abc123',docker:async()=>{throw new Error('output_limit');}});
  assert.equal(broken.category,'EXEC_FAILED');
  for(const [code,meaning] of [[1,'rejecting_or_starting'],[2,'no_response'],[3,'no_attempt']] as const) {
    const r=await fakeReadiness({probes:Array(20).fill(code)});
    assert.equal(r.result.pg_isready_exit,code);assert.equal(r.result.pg_isready_meaning,meaning);
    assert.equal(r.result.category,code===2?'SOCKET_NOT_READY':'TIMEOUT_RUNNING');
    assert.equal(r.clock,9000);
  }
});

test('diagnostics classify data permissions and initdb without exposing sensitive inspect fields', () => {
  const state={Status:'exited',Running:false,ExitCode:1,OOMKilled:false,Error:'',StartedAt:'2026-12-25T00:00:00Z',FinishedAt:'2026-12-25T00:00:02Z'};
  const logs='initdb: error: could not access directory "/var/lib/postgresql/data": Permission denied';
  assert.equal(classifyReadiness(state,logs),'PERMISSION_DENIED_DATA_DIR');
  assert.equal(classifyReadiness(state,'initdb: error: initialization failed'),'INITDB_FAILED');
  const d=diagnosticSummary({State:{...state,Health:{Status:'unhealthy',FailingStreak:2,Log:[{Output:'private row'}]}},Config:{Image:'postgres:17.6',Env:['SECRET=private'],User:''},HostConfig:{Tmpfs:{'/var/lib/postgresql/data':'rw,size=1g'},CapAdd:['CHOWN']},RestartCount:0},logs+'\nERROR: invalid input syntax: PRIVATE_ROW_WITHOUT_MARKER');
  assert.doesNotMatch(JSON.stringify(d),/PRIVATE_ROW_WITHOUT_MARKER/);
  assert.equal(d.category,'PERMISSION_DENIED_DATA_DIR');assert.equal(d.state.duration_ms,2000);
  assert.equal(d.image,'postgres:17.6');assert.equal(d.restart_count,0);
  assert.doesNotMatch(JSON.stringify(d),/private|Env|Output/);
});

test('diagnostic sanitizer removes passwords, emails, URLs, tokens, keys and SQL details; bounds lines', () => {
  const dirty=['password=abc','SECRET abc','key=abc','token abc','alice@example.test','postgres://user:abc@host/db','https://private.test','DETAIL: row value','STATEMENT: insert into x','safe startup warning'].join('\n');
  assert.equal(sanitizeDiagnosticText(dirty),'safe startup warning');
  assert.equal(sanitizeDiagnosticText(Array.from({length:100},(_,i)=>`line ${i}`).join('\n')).split('\n').length,60);
  assert.equal(sanitizeDiagnosticText('x'.repeat(9000)).length,2048);
});

// @ts-expect-error runtime JS module
import { schemaString, sanitizeCatalog } from './report.mjs';
// @ts-expect-error runtime JS module
import { parseCatalog, compareSchema } from './compare-schema.mjs';

test('schema catalog preserves metadata only, is idempotent and redacts sensitive expressions', () => {
  for(const expression of ['now()','gen_random_uuid()','uuid_generate_v4()','true','false','-12.5',"'member'::text"]) {
    assert.equal(schemaString(expression,'default'),expression);
  }
  for(const expression of ["'a@example.test'::text","'https://example.test'", "'00000000-0000-4000-8000-000000000001'", "'a'.repeat(50)","current_setting('secret')", "'"+'x'.repeat(33)+"'"]) {
    assert.equal(schemaString(expression,'default'),'redacted');
  }
  for(const definition of ['PRIMARY KEY (id)','FOREIGN KEY (trip_id) REFERENCES trips(id)',"CHECK ((role = ANY (ARRAY['admin'::text, 'member'::text])))",'CREATE UNIQUE INDEX sample ON public.trips USING btree (id)']) {
    assert.equal(schemaString(definition,'definition'),definition);
  }
  for(const secret of ['a@example.test','https://example.test','00000000-0000-4000-8000-000000000001','x'.repeat(33),'long private free text '.repeat(20)]) {
    for(const definition of [`CHECK (name = '${secret}'::text)`,`CREATE INDEX sample ON public.trips USING btree (name) WHERE (name = '${secret}'::text)`]) {
      assert.equal(schemaString(definition,'definition'),'redacted');
    }
  }
  assert.equal(schemaString("CHECK (role = 'O''Brien'::text)",'definition'),'redacted');
  assert.equal(schemaString('CHECK (this contains a long private free text message)','definition'),'redacted');
  assert.equal(schemaString('timestamp(3) with time zone','type'),'timestamp(3) with time zone');
  assert.equal(schemaString('timestamp with time zone','type'),'timestamp with time zone');
  assert.equal(schemaString('numeric(10,2)[]','type'),'numeric(10,2)[]');
  const catalog=[{name:'trips',columns:[{name:'id',format_type:'uuid',not_null:true,has_default:true,default_expression:'gen_random_uuid()'},{name:'secret',format_type:'text',has_default:true,default_expression:"'a@example.test'::text"}],constraints:[{name:'trips_pkey',definition:'PRIMARY KEY (id)'}],indexes:[{name:'trips_pkey',definition:'CREATE UNIQUE INDEX trips_pkey ON public.trips USING btree (id)'}],column_privileges:[{role:'authenticated',privilege:'select',columns:2,grantable_columns:0}]}];
  const report=sanitize({metrics:{schema_catalog:catalog},raw:'CREATE INDEX sample ON trips (id)'});
  assert.equal(report.metrics.schema_catalog[0].columns[0].default_expression,'gen_random_uuid()');
  assert.equal(report.metrics.schema_catalog[0].columns[1].default_expression,'redacted');
  assert.deepEqual(sanitize(report),report);
  assert.equal(sanitizeCatalog([{name:'https://private.test',columns:[]}]).length,0);
  assert.doesNotMatch(markdown(report),/a@example|raw/);
});

test('optional SQL catalog captures ordered columns, safe defaults, constraints, indexes and column ACL aggregates', async () => {
  const db=new PGlite({ extensions: { uuid_ossp } });
  try {
    await db.exec((await file('./prerequisites.sql')).replace(/^\\.*$/gm,''));
    await db.exec(`CREATE TABLE public.catalog_fixture(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, role text NOT NULL DEFAULT 'member', created_at timestamptz DEFAULT now(), enabled boolean DEFAULT false, n numeric DEFAULT 1.5,
      private_default text DEFAULT 'a@example.test', long_literal text CHECK (long_literal <> '${'x'.repeat(33)}'), role_check text CHECK (role_check IN ('admin','member')));
      GRANT SELECT(role) ON public.catalog_fixture TO authenticated;
      CREATE INDEX fixture_index ON public.catalog_fixture(role);`);
    const query=(await file('./verify.sql')).replace(/^\\.*$/gm,'');
    const noCatalog=await db.exec(query);
    assert.equal(Object.hasOwn((noCatalog.at(-1)!.rows[0] as {drill_metrics:object}).drill_metrics,'schema_catalog'),false);
    await db.exec("SET drill.include_schema_catalog = 'on';");
    const result=await db.exec(query);
    const metrics=(result.at(-1)!.rows[0] as {drill_metrics: {schema_catalog: {columns: {name:string;default_expression:string}[]; constraints:{definition:string}[];indexes:unknown[];column_privileges:unknown[]}[]}}).drill_metrics;
    const catalog=metrics.schema_catalog[0];
    assert.deepEqual(catalog.columns.map(c=>c.name),['id','role','created_at','enabled','n','private_default','long_literal','role_check']);
    assert.equal(catalog.columns[5].default_expression,'redacted');
    assert.equal(catalog.constraints.some(c=>c.definition==='redacted'),true);
    assert.equal(catalog.indexes.length,2);
    assert.deepEqual(catalog.column_privileges,[{role:'authenticated',privilege:'select',columns:1,grantable_columns:0}]);
    const clean=sanitize({schema_catalog:metrics.schema_catalog});
    assert.equal(clean.schema_catalog[0].columns[1].default_expression,"'member'::text");
    assert.doesNotMatch(JSON.stringify(clean),/a@example|x{33}/);
  } finally {await db.close();}
});

test('schema comparator runs synthetic report and CSV/TSV against PGlite inferred baseline', async () => {
  const catalog=[{name:'trips',columns:[{name:'id',format_type:'uuid',not_null:true},{name:'name',format_type:'character varying(20)',not_null:true},{name:'extra',format_type:'integer',not_null:false}]}];
  const result=await compareSchema(JSON.stringify({modes:[{metrics:{schema_catalog:catalog}}]}));
  const trips=result.find((t:{table:string})=>t.table==='trips');
  assert.equal(trips.present,true);assert.equal(trips.order_matches,false);
  assert.deepEqual(trips.changes.find((c:{name:string})=>c.name==='name'),{name:'name',baseline:{type:'text',not_null:true},observed:{type:'character varying(20)',not_null:true}});
  assert.equal(trips.changes.some((c:{name:string})=>c.name==='extra'),true);
  assert.equal(trips.changes.some((c:{name:string})=>c.name==='cover_url'),true);
  assert.equal(result.find((t:{table:string})=>t.table==='groups').present,false);
  for(const delimiter of [',','\t']) {
    const csv=[['table_name','column_name','format_type','is_nullable','ordinal_position'],['trips','name','text','YES','2'],['trips','id','uuid','NO','1']].map(r=>r.join(delimiter)).join('\n');
    assert.deepEqual(parseCatalog(csv)[0].columns.map((c:{name:string})=>c.name),['id','name']);
    const compared=await compareSchema(csv);
    assert.equal(compared.find((t:{table:string})=>t.table==='trips').changes.some((c:{name:string})=>c.name==='id'),false);
  }
  const quoted='table_name,column_name,format_type,is_nullable,ordinal_position\ntrip_expenses,amount,"numeric(10,2)",YES,1\n';
  assert.equal(parseCatalog(quoted)[0].columns[0].format_type,'numeric(10,2)');
  assert.throws(()=>parseCatalog('table_name,column_name\ntrips,id'),/headers/);
  assert.throws(()=>parseCatalog(JSON.stringify([{name:'trips',columns:[{name:'id',format_type:'https://private.test',not_null:false}]}])),/unsafe/);
});
