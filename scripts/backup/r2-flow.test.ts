import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, lstat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { parseCredentials, readPassphrase, createR2Client, loadR2Credentials, gpgDecrypt, spawnGpg, sendPassphrase } from './r2-credentials.mjs';
import { downloadR2, readR2Manifest, listR2 } from './r2-download.mjs';
import { inventory, fileVerified, hashFile } from './objects.mjs';
import { BackupError, writeJson } from './common.mjs';
import { encryptChunk, verifyArchive, restoreArchive, removeStaging } from './media-flow.mjs';
const good='R2_ACCESS_KEY_ID=synthetic-id\nR2_SECRET_ACCESS_KEY=synthetic-secret\nR2_ENDPOINT=https://synthetic.r2.cloudflarestorage.com\nR2_BUCKET_NAME=synthetic-bucket\n';
const md5=(s: string)=>createHash('md5').update(s).digest('hex');
async function scratch(fn: (dir: string)=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'r2-flow-'));
  try { await fn(dir); } finally { await rm(dir,{recursive:true,force:true}); }
}
const disk=async()=>{};
test('shared credentials validate format, protect values and refuse non-TTY before read',async()=> {
  const creds=parseCredentials(good);
  assert.equal(creds.R2_BUCKET_NAME,'synthetic-bucket');
  for (const bad of [good+'EVIL_CANARY=secret\n',good+'R2_SECRET_ACCESS_KEY=CANARY\n',good.replace('https://','https://CANARY@'),good.replace('.com','.com?CANARY')]) {
    assert.throws(()=>parseCredentials(bad),(e: Error)=>!e.message.includes('CANARY')&&!e.message.includes('synthetic-secret'));
  }
  await assert.rejects(readPassphrase('must not write',{isTTY:false},{isTTY:false}),/interactive/i);
  await assert.rejects(loadR2Credentials('/tmp/nonexistent-synthetic-credentials.gpg'),/missing/i);
  const client=createR2Client(creds);
  try { assert.equal(client.config.forcePathStyle,true);assert.equal(await client.config.region(),'auto'); }
  finally {client.destroy();}
});
test('synthetic GPG credential decrypt stays in memory; wrong secret errors do not echo values',async()=>scratch(async dir=> {
  const encrypted=join(dir,'synthetic.gpg'),secret=Buffer.from('synthetic credential passphrase');
  const proc=spawnGpg(['--no-options','--batch','--no-tty','--no-symkey-cache','--pinentry-mode','loopback','--passphrase-fd','3','--symmetric','--cipher-algo','AES256','--s2k-count','65011712'],{stdio:['pipe','pipe','ignore','pipe']});
  sendPassphrase(proc.stdio[3],secret);
  const done=new Promise<void>((resolve,reject)=> {proc.on('error',reject);proc.on('close',code=>code===0?resolve():reject(new Error('Synthetic encryption failed')));});
  proc.stdin.end(good);
  await Promise.all([pipeline(proc.stdout,createWriteStream(encrypted,{flags:'wx',mode:0o600})),done]);
  assert.equal(parseCredentials(await gpgDecrypt(encrypted,secret)).R2_BUCKET_NAME,'synthetic-bucket');
  await assert.rejects(gpgDecrypt(encrypted,Buffer.from('wrong')),(e: Error)=>!e.message.includes('synthetic'));
  secret.fill(0);
}));
test('JSONL owner inventory accepted; fake S3 pagination and resume do not leak keys',async()=>scratch(async dir=> {
  const objects=[{key:'private/a',size:3,etag:md5('abc')},{key:'private/b',size:3,etag:'multipart-2'}];
  const file=join(dir,'manifest.jsonl');await writeFile(file,objects.map(o=>JSON.stringify(o)).join('\n'));
  const manifest=await readR2Manifest(file,'synthetic-bucket');
  let gets=0;
  const client={send:async(command: {input: {Key?: string}})=>{assert.ok(command.input.Key);gets++;return {Body:Readable.from(['abc'])};}};
  const args={target:join(dir,'objects'),'max-bytes':'30','min-free-gb':'50'};
  const logs: string[]=[]; const log=console.log;console.log=(s: string)=>logs.push(s);
  try {
    const result=await downloadR2(client,'synthetic-bucket',manifest,args,disk);assert.equal(result.downloaded,2);
    assert.equal(gets,2);
    const resumed=await downloadR2(client,'synthetic-bucket',manifest,{...args,'max-bytes':'1'},disk);
    assert.equal(resumed.resumed,2);assert.equal(gets,2);
    const receipt=JSON.parse(await readFile(join(args.target,'private/b.receipt.json'),'utf8'));
    assert.equal(receipt.sha256,createHash('sha256').update('abc').digest('hex'));assert.equal(receipt.remote_md5_verified,false);
    await writeFile(join(args.target,'private/b'),'xyz');assert.equal(await fileVerified(join(args.target,'private/b'),objects[1]),false);
    await downloadR2(client,'synthetic-bucket',manifest,args,disk);assert.equal(gets,3);
    assert.ok(!logs.join('').includes('private/'));
    assert.equal((await lstat(join(args.target,'private/b'))).mode&0o777,0o600);
  } finally {console.log=log;}
  let page=0;
  const listed=await listR2({send:async()=>++page===1?{Contents:[{Key:'a',Size:1}],IsTruncated:true,NextContinuationToken:'next'}:{Contents:[{Key:'b',Size:2}] }},'synthetic-bucket');
  assert.equal(listed.count,2);assert.equal(page,2);
}));
test('MD5 mismatch retries three times then fails with partial removed; correct retry succeeds',async()=>scratch(async dir=> {
  const manifest=inventory([{key:'secret',size:3,etag:md5('abc')}],'r2','synthetic-bucket');
  const args={target:dir,'max-bytes':'9','min-free-gb':'50',concurrency:'1'};let calls=0;
  await assert.rejects(downloadR2({send:async()=>{calls++;return {Body:Readable.from(['bad'])};}},'synthetic-bucket',manifest,args,disk),/after retries/);
  assert.equal(calls,3);assert.ok(!(await readdir(dir)).includes('secret.partial'));
  calls=0;
  await downloadR2({send:async()=>({Body:Readable.from([++calls===1?'bad':'abc'])})},'synthetic-bucket',manifest,args,disk);
  assert.equal(calls,2);
}));
test('budget preserves completed files and refuses next fetch; reserve checked before and during download',async()=>scratch(async dir=> {
  const manifest=inventory([{key:'a',size:3,etag:md5('abc')},{key:'b',size:3,etag:md5('abc')}],'r2','synthetic-bucket');
  const args={target:dir,'max-bytes':'3','min-free-gb':'50',concurrency:'1'};let calls=0;
  const client={send:async()=>{calls++;return {Body:Readable.from(['a','bc'])};}};
  await assert.rejects(downloadR2(client,'synthetic-bucket',manifest,args,disk),/budget/);
  assert.equal(calls,1);assert.equal(await fileVerified(join(dir,'a'),manifest.objects[0]),true);
  let checks=0;
  await assert.rejects(downloadR2(client,'synthetic-bucket',manifest,args,async()=>{checks++;throw new BackupError('reserve stop');}),/reserve stop/);
  assert.equal(calls,1);assert.equal(checks,1);
  checks=0;
  await assert.rejects(downloadR2(client,'synthetic-bucket',manifest,args,async()=>{if(++checks===4) throw new BackupError('reserve stop');}),/reserve stop/);
  assert.equal(calls,2);assert.ok(!(await readdir(dir)).includes('b.partial'));
  const resumed=await downloadR2(client,'synthetic-bucket',manifest,args,disk);assert.equal(resumed.resumed,1);assert.equal(resumed.downloaded,1);
}));
test('default download concurrency is bounded at four; changed ETag stops without retry',async()=>scratch(async dir=> {
  const manifest=inventory(Array.from({length:9},(_,i)=>({key:`object-${i}`,size:3,etag:md5('abc')})),'r2','synthetic-bucket');
  let active=0,peak=0;
  const client={send:async()=>({Body:Readable.from((async function*(){
    active++;peak=Math.max(peak,active);
    try {await new Promise(resolve=>setTimeout(resolve,5));yield Buffer.from('abc');} finally {active--;}
  })())})};
  const args={target:dir,'max-bytes':'100','min-free-gb':'50'};
  await downloadR2(client,'synthetic-bucket',manifest,args,disk);
  assert.ok(peak>1);assert.ok(peak<=4);
  let calls=0;
  const changed={send:async()=>{calls++;throw {$metadata:{httpStatusCode:412}};}};
  await assert.rejects(downloadR2(changed,'synthetic-bucket',manifest,{...args,target:join(dir,'changed')},disk),/changed/);
  assert.ok(calls<=4); // Only already-started workers; no application retries.
}));
test('synthetic archive encrypt, verify, sample/full restore, tamper and gated local cleanup',async()=>scratch(async dir=> {
  const input=join(dir,'staging'),archive=join(dir,'encrypted');
  await mkdir(input,{mode:0o700});await mkdir(archive,{mode:0o700});
  const object={key:'nested/private-file',size:3,etag:md5('abc'),sha256:createHash('sha256').update('abc').digest('hex')};
  await mkdir(join(input,'nested'),{mode:0o700});
  await writeFile(join(input,object.key),'abc',{mode:0o600});
  await writeJson(join(input,object.key+'.receipt.json'),{sha256:object.sha256});
  const name='chunk-000001',list=join(archive,name+'.files');
  await writeFile(list,object.key+'\0'+object.key+'.receipt.json\0',{mode:0o600});
  const secret=Buffer.from('synthetic archive secret');
  await encryptChunk(input,list,join(archive,name+'.tar.gpg'),secret);
  await writeJson(join(archive,'archive-summary.json'),{chunks:1});
  await writeJson(join(archive,'archive-manifest.json'),{input,chunks:[{name,objects:[object]}]});
  const sums=`${await hashFile(join(archive,name+'.tar.gpg'))}  ${name}.tar.gpg\n`;
  await writeFile(join(archive,'SHA256SUMS'),sums,{mode:0o600});
  await verifyArchive(archive,secret);
  const report=await restoreArchive(archive,secret,{checkDisk:disk});assert.equal(report.status,'restore verified (sample)');assert.equal(report.checked_objects,1);
  const full=join(dir,'restored');await restoreArchive(archive,secret,{sample:false,target:full,checkDisk:disk});assert.equal(await hashFile(join(full,object.key)),object.sha256);
  assert.ok(!(await readdir(archive)).some(s=>s.startsWith('.restore-sample-')));
  await assert.rejects(verifyArchive(archive,Buffer.from('wrong passphrase')));
  await writeFile(join(archive,'SHA256SUMS'),sums.replace(/^[a-f0-9]/,sums[0]==='a'?'b':'a'));
  await assert.rejects(removeStaging(archive,input,secret),/checksum/);assert.ok((await lstat(input)).isDirectory());
  await writeFile(join(archive,'SHA256SUMS'),sums);
  await removeStaging(archive,input,secret);await assert.rejects(lstat(input));
  secret.fill(0);
}));
test('all R2 modules and download helpers only import allowed S3 operations',async()=> {
  for (const name of (await readdir(new URL('.',import.meta.url))).filter(n=>/^r2-.*\.mjs$/.test(n)).concat('objects.mjs')) {
    const source=(await readFile(new URL(name,import.meta.url),'utf8')).replace(/^\s*\/\/.*$/gm,'');
    assert.doesNotMatch(source,/\b(?:Put|Delete|Copy|ListBuckets|\w*Cors|\w*Lifecycle)\w*Command\b/i);
    for(const command of source.matchAll(/\b(\w+Command)\b/g)) assert.ok(['GetObjectCommand','HeadObjectCommand','ListObjectsV2Command'].includes(command[1]));
  }
});

test('normalized download inventory retains snapshot provenance and rejects mixed buckets',async()=>scratch(async dir=> {
  const time='2026-12-24T17:18:00Z',bucket='demo-bucket';
  const path=join(dir,'manifest.jsonl');
  await writeJson(join(dir,'summary.json'),{provider:'r2',bucket,snapshotTime:time,generatedAt:time,readOnly:true,summary:{objects:1,bytes:1}});
  await writeFile(path,JSON.stringify({key:'demo.jpg',size:1})+'\n',{mode:0o600});
  const normalized=await readR2Manifest(path,bucket);
  assert.equal(normalized.snapshotTime,time);
  await writeJson(join(dir,'r2-inventory.json'),normalized);
  assert.equal((await readR2Manifest(join(dir,'r2-inventory.json'),bucket)).snapshotTime,time);
  await assert.rejects(readR2Manifest(path,'other-bucket'));
  await writeFile(path,JSON.stringify({key:'demo.jpg',size:1,bucket:'other-bucket'})+'\n');
  await assert.rejects(readR2Manifest(path,bucket));
}));
