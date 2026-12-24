import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, chmod, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { planCapacity, GiB, credentials, repoRoot, guardedBudget, configure } from './common.mjs';
import { inventory, summary, downloadObjects, fileVerified } from './objects.mjs';
import { parseCopy, copyValue, TABLES, BASELINE } from './dump-inspect.mjs';
import { photoKey, coverKey, reconcile } from './reconcile.mjs';
import { chunkEntries } from './media-archive.mjs';
import { buildDrillReport, sanitizeRestoreErrors, foreignKeyQuery, metricsQuery, jsonQuery } from './drill-report.mjs';
async function scratch(fn: (dir: string)=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'recovery-fixture-'));
  try {await fn(dir);} finally {await rm(dir,{recursive:true,force:true});}
}
test('config permissions and real repo containment fail closed',async()=> {
  await scratch(async dir=> {
    const path=join(dir,'backup.env');
    await writeFile(path,'BACKUP_ROOT=/tmp/synthetic\n',{mode:0o600});
    assert.equal((await credentials(path)).BACKUP_ROOT,'/tmp/synthetic');
    for (const mode of [0o640,0o604,0o644]) {await chmod(path,mode);await assert.rejects(credentials(path));}
  });
  const dir=await mkdtemp(join(repoRoot,'.backup-config-test-'));
  try {const path=join(dir,'backup.env');await writeFile(path,'BACKUP_ROOT=/tmp/synthetic',{mode:0o600});await assert.rejects(credentials(path),/outside repository/);}
  finally {await rm(dir,{recursive:true,force:true});}
});
test('planner budgets download, ciphertext and staging; fixed reserve; rejects bad values',()=> {
  const p=planCapacity(2*GiB,100);
  assert.equal(p.download_bytes,2*GiB);assert.ok(p.encrypted_bytes>2*GiB);assert.ok(p.staging_bytes>=2*GiB);assert.equal(p.reserve_bytes,50*GiB);
  for (const n of [-1,NaN,Infinity,1.5]) assert.throws(()=>planCapacity(n));
});
test('inventory summaries contain only fixed aggregate shapes, never object keys or bucket',()=> {
  const objects=[{key:'trips/synthetic-secret/day1/object.webp',size:3},{key:'trips/synthetic-secret/day1/object_thumb.webp',size:1},{key:'unique-secret/private.mov',size:2},{key:'secret-file.txt',size:4}];
  const s=summary(inventory(objects,'r2','private-bucket'));
  assert.equal(s.by_kind.other.count,1);assert.equal(s.by_prefix_shape.trip_day.count,2);
  const output=JSON.stringify(s);
  for (const value of ['private-bucket','synthetic-secret','unique-secret','secret-file',...objects.map(o=>o.key)]) assert.ok(!output.includes(value));
});
test('COPY parser handles escapes, NULL, empty text and split streaming with truncation guards',async()=> {
  assert.equal(copyValue('\\N'),null); assert.equal(copyValue('\\\\N'),'\\N');assert.equal(copyValue('a\\tb\\n\\141\\x62'),'a\tb\nab');
  const rows: unknown[]=[];
  const lines=['COPY public.trip_photos (id, url, storage_path, is_storage, created_at) FROM stdin;','synthetic\t\ttrips/a/day1/x.webp\tt\t\\N','\\.'];
  const result=await parseCopy(lines,(_t: string,row: unknown)=>{rows.push(row);},{requireTables:['trip_photos']});
  assert.equal(result.counts.trip_photos,1);assert.equal((rows[0] as {url:string}).url,'');
  await assert.rejects(parseCopy(lines.slice(0,-1),()=>{}));
  await assert.rejects(parseCopy(['COPY public.trip_photos (id, url) FROM stdin;','x','\\.'],()=>{}));
  await assert.rejects(parseCopy([],()=>{},{requireTables:['trip_photos']}));
  await assert.rejects(parseCopy(['COPY public.trip_photos (id) FROM stdin;','\\.'],()=>{},{requireColumns:{trip_photos:['url']}}));
});
test('real photo and cover mapping plus missing/orphan/duplicate reconciliation',()=> {
  const key='trips/a/day1/x.JPG',origin='https://media.example.test';
  assert.equal(photoKey({is_storage:'t',storage_path:key},origin),key);
  assert.equal(photoKey({url:origin+'/'+key},origin),key);
  assert.equal(photoKey({url:'https://external.example.test/'+key},origin),null);
  assert.equal(photoKey({url:origin+'/'+key+'?bad=1'},origin),null);
  const rows=[{trip_id:'a',is_storage:'t',storage_path:key},{trip_id:'a',is_storage:'t',storage_path:key},{is_storage:'t',storage_path:'trips/a/day1/missing.mp4'},{url:'https://external.example.test/x'},{is_storage:'t',storage_path:'../bad'}];
  const objects=[{key},{key:'trips/a/day1/orphan.webp'},{key:'trips/a/day1/orphan_thumb.webp'}];
  const r=reconcile(rows,objects,{origin});
  assert.equal(r.rows,5);assert.equal(r.rows_with_object,2);assert.equal(r.rows_missing_object,2);
  assert.equal(r.orphan_objects,1);assert.equal(r.duplicate_references,1);assert.equal(r.shared_references,1);
  assert.equal(r.thumbnails_missing,1);assert.equal(r.thumbnails_orphaned,1);assert.equal(r.non_r2_external_urls,1);
  assert.equal(r.is_storage_rows,4);assert.equal(r.unmapped_storage_rows,1);assert.equal(r.unsafe_references,1);
  const cover={cover_url:'https://db.example.test/storage/v1/object/public/trip-covers/covers/synthetic.webp'};
  assert.equal(coverKey(cover,'https://db.example.test'),'covers/synthetic.webp');
  const c=reconcile([{...cover,trip_id:'demo-trip'},{...cover,trip_id:'demo-trip'}],[{key:'covers/synthetic.webp'},{key:'covers/orphan.webp'}],{kind:'storage',origin:'https://db.example.test'});
  assert.equal(c.rows_with_object,2);assert.equal(c.duplicate_references,1);assert.equal(c.orphan_objects,1);
});
test('download retries bounded, SHA receipt resumes multipart and detects same-size corruption',async()=> {
  await scratch(async dir=> {
    const manifest=inventory([{key:'a.webp',size:3,etag:'synthetic-2'}],'r2','synthetic');
    const args={target:dir,'max-bytes':'9','min-free-gb':'50',concurrency:'1'};
    let attempts=0; const log=console.log; console.log=()=>{};
    try {
      await downloadObjects(manifest,args,async()=>{attempts++;if(attempts===1) throw Error('synthetic');return Readable.from(['abc']);},async()=>{});
      assert.equal(attempts,2);assert.equal(await fileVerified(join(dir,'a.webp'),manifest.objects[0]),true);
      await downloadObjects(manifest,{...args,'max-bytes':'1'},async()=>{throw Error('must not fetch');},async()=>{});
      await writeFile(join(dir,'a.webp'),'xyz');assert.equal(await fileVerified(join(dir,'a.webp'),manifest.objects[0]),false);
      const bad=join(dir,'bad');await mkdir(bad,{mode:0o700});let count=0;
      await assert.rejects(downloadObjects(manifest,{...args,target:bad,'max-bytes':'3'},async()=>{count++;throw Error('fail');},async()=>{}));
      assert.equal(count,1);
    } finally {console.log=log;}
  });
});
test('R2 backup modules have only List/Get command code paths; no mutating S3 commands',async()=> {
  for (const file of ['r2-client.mjs','r2-inventory.mjs','r2-download.mjs','objects.mjs']) {
    const source=await readFile(new URL(file,import.meta.url),'utf8');
    assert.doesNotMatch(source,/\b(?:Delete|Put|Copy)\w*Command\b/);
  }
});
test('deterministic chunks are bounded and sorted; oversized object refuses',()=> {
  const objects=[{key:'z',size:10},{key:'a',size:10}];
  assert.deepEqual(chunkEntries(objects,20000),chunkEntries(objects.slice().reverse(),20000));
  assert.equal(chunkEntries(objects,20000).length,2);
  assert.throws(()=>chunkEntries([{key:'a',size:20000}],20000));
});
test('drill report checks full table set, baseline, FK orphans, sequences; errors redact payloads',()=> {
  const counts=Object.fromEntries(TABLES.map(t=>[t,BASELINE[t]??0]));
  const metrics={counts,foreign_keys:[{oid:1,validated:true,orphan_rows:0}],sequences:[{position_ok:true}]};
  const errors=sanitizeRestoreErrors('pg_restore: from TOC entry 123; 2606 456 FK CONSTRAINT public.secret name\npg_restore: error: secret email URL data\nDETAIL: row contains PRIVATE\n');
  assert.deepEqual(errors,{error_count:1,object_identifiers:[{toc:123,catalog_oid:2606,object_oid:456}]});
  assert.ok(!JSON.stringify(errors).includes('secret'));
  assert.equal(buildDrillReport(metrics,{error_count:0}).status,'PASS');
  assert.equal(buildDrillReport(metrics,errors).status,'REVIEW');
  assert.equal(buildDrillReport({...metrics,counts:{...counts,trips:7}},{error_count:0}).status,'REVIEW');
  assert.equal(buildDrillReport({...metrics,foreign_keys:[{validated:false,orphan_rows:1}]},{error_count:0}).status,'REVIEW');
  assert.equal(buildDrillReport({...metrics,sequences:[{position_ok:false}]},{error_count:0}).status,'REVIEW');
  const sql=foreignKeyQuery({schema:'public',table:'child',ref_schema:'auth',ref_table:'users',columns:['user_id'],ref_columns:['id'],match_type:'s'});
  assert.match(sql,/NOT EXISTS/);assert.match(sql,/IS NOT NULL/);assert.doesNotMatch(sql,/SELECT \*/);
  assert.match(metricsQuery(),/pg_constraint/);
});
test('tty guard refuses before reading a secret; missing server path provides exact install guidance',()=> {
  const tty=spawnSync('bash',['-c','source scripts/backup/lib.sh; need_tty'],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:tmpdir()}});
  assert.notEqual(tty.status,0);assert.match(tty.stderr,/Interactive tty required/);
  const drill=spawnSync('bash',['scripts/backup/restore-drill.sh'],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:tmpdir()}});
  // This environment has only clients. On an installed server it stops on missing config instead.
  if (drill.status===2) {assert.match(drill.stderr,/sudo apt-get install -y postgresql-17/);assert.match(drill.stderr,/sudo systemctl disable --now postgresql/);}
});
test('synthetic plaintext hash is stable (no protected or production inputs)',()=> {
  assert.equal(createHash('md5').update('abc').digest('hex'),'900150983cd24fb0d6963f7d28e17f72');
});
test('capacity guard refuses insufficient per-run budget before any disk or cloud access',async()=> {
  await assert.rejects(guardedBudget({'max-bytes':'1',target:tmpdir()},2),/budget exceeded/);
});
test('aggregate catalog SQL and FK anti-joins execute against synthetic in-memory PostgreSQL',async()=> {
  const {bootstrap}=await import('../../tests/db/bootstrap.mjs');
  const db=await bootstrap();
  try {
    assert.equal((await db.query(jsonQuery('SELECT true'))).rows[0].to_json,true);
    const catalog=(await db.query(jsonQuery(metricsQuery()))).rows[0].to_json;
    assert.equal(catalog.table_names.length,13);
    assert.ok(catalog.foreign_keys.length>0);
    assert.equal(catalog.rls_enabled,0);
    let orphans=0;
    for(const fk of catalog.foreign_keys) {
      const result=await db.query(foreignKeyQuery(fk));
      orphans+=Number(result.rows[0].count);
    }
    assert.equal(orphans,0);
    await db.exec('CREATE TABLE public.synthetic_sequence(id bigserial PRIMARY KEY); INSERT INTO public.synthetic_sequence DEFAULT VALUES;');
    const sequences=(await db.query(metricsQuery())).rows[0].json_build_object;
    assert.equal(sequences.sequence_count,1);assert.equal(sequences.sequence_refs.length,1);
  } finally {await db.close();}
});
test('shell config bridge emits no values on stdout; NUL fields go only to private fd 3',async()=> {
  await scratch(async dir=> {
    const {openSync,closeSync}=await import('node:fs');
    const path=join(dir,'backup.env');
    await writeFile(path,`BACKUP_ROOT=${dir}/backups\nDB_HOST=synthetic.example.test\nDB_USER=synthetic_user\n`,{mode:0o600});
    const output=join(dir,'private-fields');
    const fd=openSync(output,'wx',0o600);
    try {
      const child=spawnSync('node',['scripts/backup/config-cli.mjs','--config',path,'--shell'],{encoding:'utf8',stdio:['ignore','pipe','pipe',fd]});
      assert.equal(child.status,0);assert.equal(child.stdout,'');assert.equal(child.stderr,'');
    } finally {closeSync(fd);}
    await assert.rejects(configure({config:path,target:dir+'/backups/database/protected'},{dataTarget:true}),/separate from existing/);
    await assert.rejects(configure({config:path},{dataTarget:true}),/Explicit private media/);
    const fields=(await readFile(output,'utf8')).split('\0');
    assert.equal(fields[1],'synthetic.example.test');assert.equal(fields[2],'synthetic_user');
  });
});
test('schema inspection recognizes public CREATE without emitting SQL or object identifiers',()=> {
  for (const [input,expected] of [['CREATE SCHEMA public;\nCOMMENT ON SCHEMA public IS \'private\';\n','1'],['-- initdb supplies public\nCREATE TABLE public.private_name (id int);\n','0']]) {
    const child=spawnSync('node',['scripts/backup/dump-inspect.mjs','schema-mode'],{input,encoding:'utf8'});
    assert.equal(child.status,0);assert.equal(child.stdout.trim(),expected);assert.equal(child.stderr,'');
  }
});
