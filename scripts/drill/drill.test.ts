import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable, Writable } from 'node:stream';
// @ts-expect-error runtime JS module
import { inspectAndDrain } from './stream.mjs';
import { PGlite } from '@electric-sql/pglite';
// JS modules are executed directly by Node's test runner.
// @ts-expect-error no declaration needed for this runtime module
import { sanitize, errorClassifier, buildReport, TABLES, markdown } from './report.mjs';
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
  for (const pattern of [/name: trip-record-drill/, /restart: "no"/, /mem_limit: 2g/, /memswap_limit: 2g/, /cpus: 2/, /pids_limit: 512/, /read_only: true/, /cap_drop: \[ALL\]/, /no-new-privileges:true/, /internal: true/, /max-size: 10m/, /max-file: "2"/, /size=4g/, /listen_addresses=/]) assert.match(compose,pattern);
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
  const db = new PGlite();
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
