import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir, chmod, stat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { parseCopy } from './dump-inspect.mjs';
import { inventory } from './objects.mjs';
import { photoKey, reconcile, readInventory, writeDetailedReport, preflight } from './reconcile.mjs';

const key='trips/demo-trip/day1/demo.jpg';
const snapshot='2026-12-24T17:18:00Z';
async function scratch(fn: (dir:string)=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'reconcile-demo-'));
  try {await fn(dir);} finally {await rm(dir,{recursive:true,force:true});}
}
test('origin-independent legacy mapping uses hotfix safety before URL normalization',()=> {
  assert.equal(photoKey({url:'https://retired.example.test/'+key}),key);
  assert.equal(photoKey({url:'https://retired.example.test/legacy%20photo.JPG'}),'legacy photo.JPG');
  for (const path of ['a/../bad.jpg','a/%2e%2e/bad.jpg','a/%5cbad.jpg','%2fabsolute.jpg','a.jpg?token=demo','a.jpg#demo','a%3fb.jpg','a%23b.jpg','C:/absolute.jpg']) {
    assert.equal(photoKey({url:'https://retired.example.test/'+path}),null,path);
  }
  assert.equal(photoKey({url:'http://retired.example.test/'+key}),null);
});
test('COPY rows distinguish unsafe, shared, duplicate, trip mismatch, videos and Storage',async()=> {
  const rows: Record<string,unknown>[]=[];
  await parseCopy([
    'COPY public.trip_photos (id, trip_id, is_storage, storage_path, url) FROM stdin;',
    `demo-row-1\tdemo-trip\tt\t${key}\t\\N`,
    `demo-row-2\tdemo-trip\tt\t${key}\t\\N`,
    `demo-row-3\tother-trip\tf\t\\N\thttps://retired.example.test/${key}`,
    'demo-row-4\tdemo-trip\tf\t\\N\thttps://retired.example.test/old.JPG',
    'demo-row-5\tdemo-trip\tt\ttrips/demo-trip/day1/movie.mp4\t\\N',
    'demo-row-6\tdemo-trip\tt\t../bad.jpg\t\\N',
    'demo-row-7\tdemo-trip\tt\told.jpg\thttps://db.example.test/storage/v1/object/public/photos/old.jpg',
    '\\.',
  ],(_table: string,row: Record<string,unknown>)=>{rows.push(row);});
  const objects=[{key},{key:'orphan.jpg'},{key:'orphan_thumb.webp'}];
  const result=reconcile(rows,objects,{storageManifest:inventory([{key:'old.jpg',size:1}],'supabase-storage','photos')});
  assert.equal(result.unsafe_references,1);
  assert.equal(result.shared_references,1);
  assert.equal(result.duplicate_references,1);
  assert.equal(result.trip_prefix_mismatch,1);
  assert.equal(result.trip_prefix_not_applicable,2);
  assert.equal(result.missing_originals,2);
  assert.equal(result.missing_thumbnails,2);
  assert.equal(result.orphan_objects,1);
  assert.equal(result.orphan_thumbnails,1);
  assert.equal(result.video_references,1);
  assert.equal(result.missing_videos,1);
  assert.equal(result.supabase_storage_rows,1);
  assert.equal(result.storage_rows_with_object,1);
  assert.equal(result.legacy_origins.other_external,2);
  const publicText=JSON.stringify(result);
  for (const secret of ['demo-row','demo-trip','example.test','old.jpg']) assert.ok(!publicText.includes(secret));
});
test('inventory run and media formats validate provenance, time and mixed buckets',async()=>scratch(async dir=> {
  const put=async(name:string,data:unknown)=>writeFile(join(dir,name),JSON.stringify(data)+'\n',{mode:0o600});
  await put('manifest.jsonl',{key,size:1});
  await put('summary.json',{generatedAt:snapshot,readOnly:true,summary:{objects:1,bytes:1}});
  await assert.rejects(readInventory(dir)); // historical JSONL has no bucket attestation
  const old=await readInventory(dir,{bucket:'demo-bucket'});
  assert.equal(old.snapshotTime,snapshot);
  assert.equal(old.bucketVerification,'owner_attested');
  await put('r2-inventory.json',{...inventory([{key,size:1}],'r2','demo-bucket'),snapshotTime:snapshot});
  const media=await readInventory(join(dir,'r2-inventory.json'));
  assert.equal(media.snapshotTime,snapshot);
  await assert.rejects(readInventory(join(dir,'r2-inventory.json'),{bucket:'other-bucket'}));
  await put('manifest.jsonl',{key,size:1,bucket:'other-bucket'});
  await assert.rejects(readInventory(dir,{bucket:'demo-bucket'}));
  await put('r2-inventory.json',inventory([{key,size:1}],'r2','demo-bucket'));
  await assert.rejects(readInventory(join(dir,'r2-inventory.json'))); // never use mtime as snapshot
}));
test('private report refuses overwrite, open permissions and escapes; console CLI errors are JSON',async()=>scratch(async dir=> {
  const target=join(dir,'reports'); await mkdir(target,{mode:0o700});
  await writeDetailedReport(dir,target,'reconcile-demo.json',{rows:[{id:'demo-row',key}]});
  assert.equal((await stat(join(target,'reconcile-demo.json'))).mode&0o777,0o600);
  await assert.rejects(writeDetailedReport(dir,target,'reconcile-demo.json',{}));
  await assert.rejects(writeDetailedReport(dir,target,'../escape.json',{}));
  await chmod(target,0o755);
  await assert.rejects(writeDetailedReport(dir,target,'reconcile-other.json',{}));
  const run=spawnSync('node',['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','--experimental-strip-types','scripts/backup/reconcile.mjs','--dry-run'],{encoding:'utf8'});
  assert.notEqual(run.status,0);
  assert.equal(JSON.parse(run.stderr.trim()).state,'error');
}));

test('origin classes and optional legacy origin never expose hostnames',()=> {
  const rows=[
    {url:'https://demo.r2.dev/old.jpg'},
    {url:'https://configured.example.test/old.jpg'},
    {url:'https://external.example.test/old.jpg'},
    {is_storage:'t',url:'https://db.example.test/storage/v1/object/public/photos/old.jpg'},
  ];
  assert.deepEqual(reconcile(rows,[],{origin:'https://configured.example.test'}).legacy_origins,
    {r2_dev_like:1,configured:1,supabase_storage:1,other_external:1});
  assert.equal(reconcile(rows,[]).missing_originals,1);
  assert.equal(reconcile(rows,[]).storage_unchecked_rows,1);
  assert.equal(reconcile([{url:'https://retired.example.test/old.jpg'}],[]).trip_prefix_status,'not_applicable');
});


test('dry-run preflight checks real synthetic inputs, permissions and capacity without secrets or writes',async()=>scratch(async root=> {
  const dump=join(root,'database'),report=join(root,'reports');
  await mkdir(dump,{mode:0o700});await mkdir(report,{mode:0o700});
  const text='synthetic ciphertext';
  await writeFile(join(dump,'public.dump.gpg'),text,{mode:0o600});
  await writeFile(join(dump,'SHA256SUMS'),createHash('sha256').update(text).digest('hex')+'  public.dump.gpg\n',{mode:0o600});
  const path=join(root,'r2-inventory.json');
  await writeFile(path,JSON.stringify({...inventory([{key,size:1}],'r2','demo-bucket'),snapshotTime:snapshot}),{mode:0o600});
  const args={kind:'r2',manifest:path,'backup-root':root,'dump-dir':dump,'db-snapshot-time':'2026-12-24T18:38:00Z',target:report,report:'reconcile-demo.json','dry-run':true};
  let capacity=0;
  const checks={checkTool:()=>{},checkDisk:async(_args:unknown,bytes:number)=>{capacity=bytes;}};
  await preflight(args,checks);
  assert.ok(capacity>1024**2);
  assert.deepEqual(await readdir(report),[]);
  await assert.rejects(preflight(args,{...checks,checkDisk:async()=>{throw Error('synthetic reserve refusal');}}));
  await assert.rejects(preflight({...args,'db-snapshot-time':undefined},checks));
  await chmod(path,0o644);await assert.rejects(preflight(args,checks));
}));

test('reconcile failures expose stable safe identifiers and preserve numeric exit codes',async()=>scratch(async root=> {
  const {errorResult,BackupError}=await import('./common.mjs');
  const {checkDumpChecksum}=await import('./dump-inspect.mjs');
  const {options}=await import('./reconcile.mjs');
  const target=join(root,'reports');await mkdir(target,{mode:0o700});
  const check=async(action:()=>Promise<unknown>,code:string,exit:number)=> {
    await assert.rejects(action,error=> {
      const result=errorResult(error);
      const json=JSON.stringify({state:'error',exit_code:result.exitCode,code:result.code,hint:result.hint});
      assert.equal(result.code,code);assert.equal(result.exitCode,exit);assert.ok(result.hint.length>0);
      for(const privateValue of [root,key,'demo-row','private-secret']) assert.ok(!json.includes(privateValue),json);
      return true;
    });
  };
  await check(async()=>options(['--private-secret']), 'CONFIG_INVALID',28);
  await check(()=>writeDetailedReport(root,target,'reconcile-../private-secret.json',{}),'INVALID_REPORT_NAME',28);
  await writeDetailedReport(root,target,'reconcile-r2.json',{});
  await check(()=>writeDetailedReport(root,target,'reconcile-r2.json',{}),'REPORT_EXISTS',28);
  await chmod(target,0o755);
  await check(()=>writeDetailedReport(root,target,'reconcile-photos.json',{}),'TARGET_NOT_PRIVATE',23);
  await chmod(target,0o500);
  await check(()=>writeDetailedReport(root,target,'reconcile-photos.json',{}),'TARGET_PERMISSION',22);
  await chmod(target,0o700);
  await check(()=>writeDetailedReport(root,root,'reconcile-photos.json',{}),'TARGET_PERMISSION',28);
  const {symlink}=await import('node:fs/promises');await symlink(target,join(root,'linked'));
  await check(()=>writeDetailedReport(root,join(root,'linked'),'reconcile-photos.json',{}),'TARGET_PERMISSION',22);
  await check(()=>readInventory(join(root,'private-secret')),'MANIFEST_MISSING',28);
  await writeFile(join(target,'SHA256SUMS'),'synthetic checksum',{mode:0o600});
  await check(()=>checkDumpChecksum(target),'DUMP_MISSING',21);
  for(const [category,code,exit] of [
    ['DECRYPTION_FAILED','DECRYPT_FAILED',25],['INSUFFICIENT_DISK_SPACE','INSUFFICIENT_SPACE',26],
    ['CHECKSUM_MISMATCH','CHECKSUM_MISMATCH',24],['TTY_REQUIRED','TTY_REQUIRED',27],
    ['CONFIG_INVALID','CONFIG_INVALID',28],['UNEXPECTED_ERROR','UNEXPECTED_ERROR',70],
  ] as const) await check(async()=>{throw new BackupError(root+key+'private-secret',category);},code,exit);
  for(const [code,expected,exit] of [['EACCES','TARGET_PERMISSION',22],['EPERM','TARGET_PERMISSION',22],['ENOSPC','INSUFFICIENT_SPACE',26]] as const)
    await check(async()=>{throw Object.assign(new Error(root+key),{code});},expected,exit);
  await check(async()=>{throw new Error(root+key);},'UNEXPECTED_ERROR',70);
}));
