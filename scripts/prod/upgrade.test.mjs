import test from 'node:test';
import assert from 'node:assert/strict';
import { argumentsFor,loadSteps,applySteps,transactionSql,inventoryQueries } from './upgrade.mjs';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { pgEnvironment,restoreList,restoreDiagnostic,publicationRestoreSql,main as backupMain } from './backup.mjs';
import { snapshotDifference } from '../../tests/db/restore-snapshot.mjs';
import { mkdtemp,rm,stat,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const url='postgresql://synthetic:synthetic@127.0.0.1:55661/postgres';
test('publication restore keeps columns, filters and quoted identifiers; creates only in rehearsal',()=>{
 const rows=[{pubname:'supabase_realtime',schemaname:'public',tablename:'trip_itinerary',attnames:null,rowfilter:null},
  {pubname:'synthetic"publication',schemaname:'public',tablename:'synthetic"table',attnames:['id','synthetic"column'],rowfilter:'(id > 0)'}];
 const sql=publicationRestoreSql(rows);
 assert.equal(sql,'BEGIN;\nALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."trip_itinerary";\nALTER PUBLICATION "synthetic""publication" ADD TABLE ONLY "public"."synthetic""table" ("id", "synthetic""column") WHERE ((id > 0));\nCOMMIT;\n');
 assert.doesNotMatch(sql,/CREATE PUBLICATION|DROP|SET TABLE/);
 const rehearsal=publicationRestoreSql([...rows,rows[0]],{rehearsal:true});
 assert.equal((rehearsal.match(/DO LANGUAGE plpgsql/g)??[]).length,2);
 assert.match(rehearsal,/IF NOT EXISTS.*pg_publication/);
 assert.match(rehearsal,/CREATE PUBLICATION "supabase_realtime"/);
 for(const value of [undefined,{},[{...rows[0],attnames:[]}],[{...rows[0],rowfilter:undefined}],[{...rows[0],tablename:'bad\0name'}]])assert.throws(()=>publicationRestoreSql(value),/INVALID_PUBLICATION_CATALOG/);
 assert.throws(()=>publicationRestoreSql([{...rows[0],attnames:'{id,day,location}'}]),/INVALID_PUBLICATION_CATALOG/);
 const toc=['1; 6104 1 PUBLICATION - supabase_realtime postgres','2; 0 0 PUBLICATION TABLE public supabase_realtime trip_itinerary postgres','3; 0 0 COMMENT - PUBLICATION supabase_realtime postgres','4; 0 0 PUBLICATION TABLES IN SCHEMA public supabase_realtime postgres','5; 1259 5 TABLE public trip_itinerary postgres'].join('\n');
 for(const managedProject of [false,true])assert.equal(restoreList(toc,{managedProject}),toc.split('\n').at(-1));
});
test('offline publication command writes private SQL and refuses overwrites',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'synthetic-publication-'));
 try {
  const input=join(directory,'catalog.json'),output=join(directory,'publication.sql');
  await writeFile(input,JSON.stringify({publication:[{pubname:'supabase_realtime',schemaname:'public',tablename:'trip_itinerary',attnames:null,rowfilter:null}]}));
  await backupMain(['restore-publications','supabase',input,output]);
  assert.equal(await readFile(output,'utf8'),publicationRestoreSql(JSON.parse(await readFile(input,'utf8')).publication));
  assert.equal((await stat(output)).mode&0o777,0o600);
  await assert.rejects(backupMain(['restore-publications','pg17',input,output]),/EEXIST/);
 } finally {await rm(directory,{recursive:true,force:true});}
});
test('publication SQL restores exact membership in memory and rolls back conflicts',async()=>{
 const { PGlite }=await import('@electric-sql/pglite');
 const db=new PGlite();
 try {
  await db.exec('create table public.synthetic_table(id int primary key, day int, note text); create publication supabase_realtime;');
  const rows=[{pubname:'supabase_realtime',schemaname:'public',tablename:'synthetic_table',attnames:['id','day'],rowfilter:'(day > 0)'},
   {pubname:'synthetic\'\\"publication',schemaname:'public',tablename:'synthetic_table',attnames:null,rowfilter:null}];
  await assert.rejects(db.exec(publicationRestoreSql(rows)),/does not exist/);
  await db.exec('rollback');
  assert.equal((await db.query('select * from pg_publication_tables')).rows.length,0);
  await db.exec(publicationRestoreSql(rows,{rehearsal:true}));
  const catalog=await db.query(inventoryQueries.publication);
  const actual=catalog.rows;
  // The shared backup/snapshot query must use a type node-pg parses as an array.
  const field=catalog.fields.find(field=>field.name==='attnames');
  assert.equal(field.dataTypeID,114); // json, not the unparsed name[] OID 1003
  assert.deepEqual(pg.types.getTypeParser(field.dataTypeID)(JSON.stringify(actual[0].attnames)),['id','day']);
  assert.deepEqual(actual,[rows[0],{...rows[1],attnames:['id','day','note']}]);
  await assert.rejects(db.exec(publicationRestoreSql([rows[0]])),/already member/);
  await db.exec('rollback');
  assert.deepEqual((await db.query(inventoryQueries.publication)).rows,actual);
 } finally {await db.close();}
});
test('snapshot difference exposes fixed keys and counts without private rows or identifiers',()=>{
 const before={catalog:{publication:[{private:'synthetic row'}]},sequences:{'private sequence':[{last_value:2}]},'private table':[{private:'synthetic row'}]};
 assert.equal(snapshotDifference(before,structuredClone(before)),'');
 const after={catalog:{publication:[]},sequences:{},'private table':[]};
 assert.equal(snapshotDifference(after,before),'RESTORE_SNAPSHOT_DIFFER keys=catalog.publication,table_rows:1,sequences:1');
});
test('restore lists keep app definitions and data, skip existing schemas and Supabase-managed definitions',()=>{
  const entries=[
    '1; 2615 1 SCHEMA - public postgres',
    '2; 2615 2 SCHEMA - auth postgres',
    '3; 2615 3 SCHEMA - storage postgres',
    '4; 2615 4 SCHEMA - app_private postgres',
    '5; 1259 5 TABLE public trips postgres',
    '6; 0 5 TABLE DATA public trips postgres',
    '7; 1259 7 TABLE auth users postgres',
    '8; 0 7 TABLE DATA auth users postgres',
    '9; 0 9 TABLE DATA auth identities postgres',
    '10; 0 10 TABLE DATA auth schema_migrations postgres',
    '11; 0 11 TABLE DATA storage buckets postgres',
    '12; 0 12 TABLE DATA storage objects postgres',
    '13; 0 13 ACL auth TABLE users postgres',
    '14; 0 14 COMMENT - SCHEMA auth postgres',
    '15; 1255 15 FUNCTION auth uid() postgres',
    '16; 0 16 POLICY storage objects private_media postgres',
    '17; 0 17 TABLE DATA storage migrations postgres',
  ];
  assert.equal(restoreList(entries.join('\n')),entries.slice(1).join('\n'));
  const managed={existingSchemas:['public','auth','storage'],managedProject:true};
  assert.equal(restoreList(entries.join('\n'),managed),[3,4,7,8,10,11,5].map(i=>entries[i]).join('\n'));
  const shuffled=[...entries.slice(0,7),...entries.slice(7).reverse()];
  assert.equal(restoreList(shuffled.join('\n'),managed),restoreList(entries.join('\n'),managed));
  const appNames='18; 1259 18 TABLE public storage postgres\n19; 0 18 TABLE DATA public storage postgres\n20; 1255 20 FUNCTION public auth() postgres';
  assert.equal(restoreList(appNames,managed),appNames);
});
test('restore prerequisites install providers before defaults and reject a misplaced extension',async()=>{
  const { stagingDatabase }=await import('../../tests/db/staging-bootstrap.mjs');
  const sql=await readFile(new URL('./restore-prerequisites.sql',import.meta.url),'utf8');
  const db=await stagingDatabase();
  try {
    await db.exec('drop extension "uuid-ossp"; drop schema extensions;');
    await db.exec(sql);
    await db.exec(sql); // Safe to verify an already prepared target.
    await db.exec('create table public.restore_default_probe(id uuid default extensions.uuid_generate_v4()); insert into public.restore_default_probe default values;');
    assert.equal((await db.query('select count(*)::int n from public.restore_default_probe')).rows[0].n,1);
    await db.exec('alter extension pgcrypto set schema public');
    await assert.rejects(db.exec(sql),/RESTORE_PREREQUISITES_MISMATCH/);
    await db.exec('rollback');
  } finally {await db.close();}
});
test('restore TOC skips prepared extensions and managed schema metadata but retains custom objects and ACL',()=>{
  const skip=[
    '21; 2615 21 SCHEMA - extensions postgres',
    '22; 3079 22 EXTENSION - uuid-ossp ',
    '23; 0 0 COMMENT - EXTENSION uuid-ossp ',
    '24; 3079 24 EXTENSION - pgcrypto ',
    '25; 0 0 COMMENT - EXTENSION pgcrypto ',
    '26; 3079 26 EXTENSION - plpgsql ',
    '27; 0 0 COMMENT - EXTENSION plpgsql ',
  ];
  const schemaMetadata=[
    '28; 0 0 ACL - SCHEMA extensions postgres',
    '29; 0 0 COMMENT - SCHEMA extensions postgres',
  ];
  const keep=[
    '30; 1255 30 FUNCTION extensions custom_helper() postgres',
    '31; 0 0 ACL extensions FUNCTION custom_helper() postgres',
    '32; 0 0 ACL public TABLE trips postgres',
    '33; 3079 33 EXTENSION - other_provider ',
  ];
  const toc=[...skip,...schemaMetadata,...keep].join('\n');
  assert.equal(restoreList(toc),[...schemaMetadata,...keep].join('\n'));
  assert.equal(restoreList(toc,{managedProject:true}),keep.join('\n'));
});
test('restore diagnostic exposes structural failure, bounds output and hides SQL context and credentials',()=>{
  const error='pg_restore: error: could not execute query: ERROR: schema "public" already exists\nCommand was: CREATE SCHEMA public;\nCONTEXT: COPY users, line 1: private-data\nDETAIL: Key (email)=(private-data) already exists\npg_restore: error: synthetic-password';
  const safe=restoreDiagnostic(error,{PGPASSWORD:'synthetic-password'});
  assert.match(safe,/schema \[identifier\] already exists/);
  assert.doesNotMatch(safe,/private-data|CREATE SCHEMA|synthetic-password/);
  assert.ok(restoreDiagnostic('pg_restore: error: '+ 'x'.repeat(5000)).length<=1200);
});
test('production runner requires target, exact confirmation and explicit owner for writes',()=>{
  for(const args of [[],['plan'],['inventory','--target-url',url],['apply','--target-url',url,'--confirm','TRAVEL RECORD APPLY']]) assert.throws(()=>argumentsFor(args));
  assert.equal(argumentsFor(['plan','--target-url',url,'--confirm','TRAVEL RECORD PLAN','--app-only']).mode,'plan');
  assert.throws(()=>argumentsFor(['plan','--target-url',url,'--confirm','TRAVEL RECORD PLAN','--unknown']));
});
test('production app manifest is sealed, ordered and excludes fixture/performance/test-only SQL',async()=>{
  const steps=await loadSteps({appOnly:true});
  assert.equal(steps[0].source,'supabase/hotfix/realtime_drop_trip_itinerary_only.sql');
  assert.equal(steps.at(-1).id,'33_media_switch');
  for(const s of steps) {
    assert.doesNotMatch(s.path,/staging|fixtures|phase4a1|phase4b|baseline_inferred/);
    assert.doesNotMatch(s.sql,/^\s*(begin|commit);\s*$/im,'runner owns transaction boundaries');
  }
});
test('backup client receives only explicit target; refuses libpq options and never inherits PG endpoints',()=>{
  const env=pgEnvironment(url);
  assert.equal(env.PGHOST,'127.0.0.1');assert.equal(env.PGPORT,'55661');
  assert.throws(()=>pgEnvironment(url+'?options=unsafe'));
  assert.throws(()=>pgEnvironment('https://example.test'));
});
test('failed step rolls back without advancing progress or executing the next step',async()=>{
  const expected=JSON.parse(await readFile(new URL('../../supabase/production/expected-columns.json',import.meta.url),'utf8'));
  const queries=[];
  const db={query:async(sql)=>{
    queries.push(sql);
    if(sql.includes('pg_try_advisory_lock'))return {rows:[{ok:true}]};
    if(sql.includes('duplicate_tickets'))return {rows:[{tables:13,duplicate_tickets:0,invalid_amounts:0,orphan_trips:0,private_buckets:2,storage_rls:true}]};
    if(sql.includes("to_regclass('app_upgrade.progress')"))return {rows:[{started:false}]};
    if(sql.includes('information_schema.columns'))return {rows:expected};
    if(sql.includes('count(*)::int n'))return {rows:[{n:1}]};
    if(sql==='FAIL')throw new Error('sensitive SQL data');
    return {rows:[]};
  }};
  await assert.rejects(applySteps(db,[{id:'one',sha256:'abc',sql:'FAIL'},{id:'two',sha256:'def',sql:'NEVER'}],'00000000-0000-4000-8000-000000000001',()=>{}),/STEP_FAILED:one/);
  assert.ok(queries.includes('rollback'));assert.ok(!queries.includes('NEVER'));
  assert.ok(!queries.some(q=>q.startsWith('insert into app_upgrade.progress')));
});
test('AI migration outer transaction is normalized; internal commits cannot escape the progress transaction',()=>{
  assert.equal(transactionSql('-- source\nbegin;\nselect 1;\ncommit;').trim(),'-- source\n\nselect 1;');
  assert.throws(()=>transactionSql('select 1; commit; select 2;'),/STEP_TRANSACTION_CONTROL/);
  assert.throws(()=>transactionSql('begin; select 1;'),/STEP_TRANSACTION_CONTROL/);
  assert.doesNotThrow(()=>transactionSql("do $$ begin perform 1; end $$;"));
});
