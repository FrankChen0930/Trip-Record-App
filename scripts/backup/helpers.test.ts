import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { GiB, checkCapacity, parseDedicatedEnv, credentials, safeKey, safeDestination, pgConnection, assertExpectedHost, limits } from './common.mjs';
import { inventory, singlePartMd5, fileVerified, downloadObjects } from './objects.mjs';
import { buildManifest } from './manifest.mjs';
import { verifyManifest, compareRowCounts, compareObjects } from './verify.mjs';
import { restoreTarget, extractSafeTar } from './restore-drill.mjs';
import { isolatedEnv } from '../dev/with-isolated-env.mjs';

async function scratch(fn: (dir: string) => Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'trip-backup-test-'));
  try { await fn(dir); } finally { await rm(dir,{recursive:true,force:true}); }
}
test('capacity checks reserve on BOTH filesystems, caps, equality and invalid values', () => {
  const base={freeBytes:100*GiB,hostFreeGb:79,plannedBytes:20*GiB,maxBytes:25*GiB,minFreeGb:50};
  assert.equal(checkCapacity(base),true);
  assert.equal(checkCapacity({...base,hostFreeGb:70}),true);
  assert.throws(()=>checkCapacity({...base,hostFreeGb:69}));
  assert.throws(()=>checkCapacity({...base,freeBytes:69*GiB}));
  assert.throws(()=>checkCapacity({...base,maxBytes:19*GiB}));
  for (const bad of [-1,NaN,Infinity]) assert.throws(()=>checkCapacity({...base,hostFreeGb:bad}));
  assert.throws(()=>limits({'max-bytes':'0','min-free-gb':'50'}));
});
test('dedicated credentials parsed without shell expansion; names and paths enforced', async () => {
  const env=parseDedicatedEnv('BACKUP_ROOT="literal$(not-executed)"\n');
  assert.equal(env.BACKUP_ROOT,'literal$(not-executed)');
  assert.throws(()=>parseDedicatedEnv('OTHER=secret'));
  assert.throws(()=>parseDedicatedEnv('R2_SECRET_ACCESS_KEY=synthetic'),/unsupported/);
  assert.throws(()=>parseDedicatedEnv('R2_BUCKET=a\nR2_BUCKET=b'));
  await assert.rejects(credentials(undefined));
  await scratch(async dir=>{
    const path=join(dir,'backup.env'); await writeFile(path,'BACKUP_ROOT=/tmp/synthetic\n',{mode:0o600});
    assert.equal((await credentials(path)).BACKUP_ROOT,'/tmp/synthetic');
    const wrong=join(dir,'not-backup.txt'); await writeFile(wrong,'BACKUP_ROOT=/tmp/synthetic',{mode:0o600});
    await assert.rejects(credentials(wrong));
    const publicFile=join(dir,'public'); await mkdir(publicFile); const p=join(publicFile,'backup.env');
    await writeFile(p,'BACKUP_ROOT=/tmp/synthetic',{mode:0o644}); await assert.rejects(credentials(p));
  });
});
test('database dump accepts explicit local and remote targets but refuses connection override and host mismatch', () => {
  assert.equal(pgConnection('postgres://postgres:synthetic@localhost:54322/postgres').local,true);
  const remote=pgConnection('postgresql://postgres:synthetic@project.supabase.co/postgres');
  assert.equal(remote.local,false); assert.equal(remote.env.PGSSLMODE,'verify-full');
  assert.doesNotThrow(()=>assertExpectedHost(remote.host,'project.supabase.co'));
  assert.throws(()=>assertExpectedHost(remote.host,'other.example.test'));
  for (const value of ['https://example.test','postgres://localhost','postgres://user@localhost/postgres?host=evil','postgres://user@remote.example.test/db?sslmode=disable']) assert.throws(()=>pgConnection(value));
});
test('restore drill guard always refuses production and remote hosts even when allowlisted', () => {
  const env={SUPABASE_DB_URL:'postgres://postgres@localhost:54322/postgres',BACKUP_SUPABASE_URL:'http://localhost:54321',SUPABASE_SERVICE_ROLE_KEY:'synthetic'};
  assert.equal(restoreTarget(env,'test').local,true);
  assert.throws(()=>restoreTarget(env,'production'));
  assert.throws(()=>restoreTarget({...env,SUPABASE_DB_URL:'postgres://postgres@project.supabase.co/postgres',ALLOW_REMOTE_TEST_DB_HOSTS:'project.supabase.co'},'test'));
  assert.throws(()=>restoreTarget({...env,BACKUP_SUPABASE_URL:'https://project.supabase.co'},'development'));
});
test('inventory aggregates images/thumbs/videos and detects multipart; rejects duplicates and traversal', () => {
  const result=inventory([{key:'a.webp',size:3,etag:'"d41d8cd98f00b204e9800998ecf8427e"'},{key:'a_thumb.webp',size:1,etag:'abcd-2'},{key:'v.mp4',size:8,etag:''}],'r2','fixture');
  assert.equal(result.count,3); assert.equal(result.bytes,12); assert.equal(result.multipart_count,1);
  assert.equal(result.by_kind.thumbnail.bytes,1); assert.equal(result.by_kind.video.count,1);
  assert.equal(singlePartMd5('"d41d8cd98f00b204e9800998ecf8427e"'),'d41d8cd98f00b204e9800998ecf8427e');
  assert.equal(singlePartMd5('d41d8cd98f00b204e9800998ecf8427e-2'),null);
  for (const key of ['../x','/tmp/x','a/../../x','a\\x','a//x']) assert.throws(()=>safeKey(key));
  assert.throws(()=>inventory([{key:'a',size:1},{key:'a',size:1}],'r2','fixture'));
  assert.throws(()=>inventory([{key:'a',size:-1}],'r2','fixture'));
});
test('SHA-256 manifest verification detects same-size mutation, missing and extra files; row comparisons fail closed', async () => {
  await scratch(async dir=>{
    await writeFile(join(dir,'a.txt'),'abc'); await mkdir(join(dir,'nested')); await writeFile(join(dir,'nested/b.txt'),'def');
    const manifest=await buildManifest(dir); assert.equal(manifest.count,2);
    assert.equal((await verifyManifest(dir,manifest)).files,2);
    await writeFile(join(dir,'a.txt'),'xyz'); await assert.rejects(verifyManifest(dir,manifest));
    await writeFile(join(dir,'a.txt'),'abc'); await writeFile(join(dir,'extra.txt'),'extra'); await assert.rejects(verifyManifest(dir,manifest));
    await rm(join(dir,'extra.txt')); await rm(join(dir,'nested/b.txt')); await assert.rejects(verifyManifest(dir,manifest));
  });
  assert.equal(compareRowCounts({trips:'3'},{trips:3}),1);
  assert.throws(()=>compareRowCounts({trips:3},{trips:2}));
  assert.throws(()=>compareRowCounts({trips:3},null));
});
test('object verification and resume detect corruption; multipart needs a local SHA-256 receipt', async () => {
  await scratch(async dir=>{
    const path=join(dir,'a.webp'); await writeFile(path,'abc');
    const object={key:'a.webp',size:3,etag:'900150983cd24fb0d6963f7d28e17f72'};
    assert.equal(await fileVerified(path,object),true);
    assert.equal((await compareObjects(dir,inventory([object],'r2','fixture'))).count,1);
    assert.equal(await fileVerified(path,{...object,etag:'abcd-2'}),false);
    await writeFile(path,'xyz'); assert.equal(await fileVerified(path,object),false);
    await assert.rejects(compareObjects(dir,inventory([object],'r2','fixture')));
  });
});
test('backup paths reject symlink escape; checksum manifest refuses symlinks and partial files', async () => {
  await scratch(async dir=>{
    const root=join(dir,'root'); await mkdir(root); await symlink(dir,join(root,'escape'));
    await assert.rejects(safeDestination(root,'escape/wrong.txt'));
    await assert.rejects(buildManifest(root));
    await rm(join(root,'escape')); await writeFile(join(root,'x.part'),'incomplete');
    await assert.rejects(buildManifest(root));
  });
});
test('USTAR extraction handles synthetic archive, enforces capacity and rejects symlinks', async () => {
  await scratch(async dir=>{
    const source=join(dir,'source'); await mkdir(source); await writeFile(join(source,'a.txt'),'abc');
    const archive=join(dir,'fixture.tar');
    assert.equal(spawnSync('tar',['--format=ustar','-cf',archive,'-C',source,'.'],{env:isolatedEnv(process.env,'test')}).status,0);
    const out=join(dir,'out'); await mkdir(out,{mode:0o700});
    await extractSafeTar(archive,out,10000); assert.equal(await readFile(join(out,'a.txt'),'utf8'),'abc');
    const small=join(dir,'small'); await mkdir(small,{mode:0o700}); await assert.rejects(extractSafeTar(archive,small,2));
    await symlink('a.txt',join(source,'link'));
    assert.equal(spawnSync('tar',['--format=ustar','-cf',join(dir,'link.tar'),'-C',source,'.'],{env:isolatedEnv(process.env,'test')}).status,0);
    const bad=join(dir,'bad'); await mkdir(bad,{mode:0o700}); await assert.rejects(extractSafeTar(join(dir,'link.tar'),bad,10000));
  });
});
test('all backup CLIs support offline dry-run with no credentials or side effects', async () => {
  const originalArgv=process.argv; const originalLog=console.log;
  const messages: string[]=[];
  try {
    console.log=(...args: unknown[])=>{messages.push(args.join(' '));};
    for (const name of ['preflight','r2-inventory','r2-download','db-dump','storage-backup','encrypt','decrypt','manifest','verify','restore-drill']) {
      // Import while argv still identifies this test, so CLI entrypoint does not run.
      process.argv=originalArgv;
      const cliModule=await import(`./${name}.mjs`);
      process.argv=['node','offline-fixture','--dry-run'];
      await cliModule.main();
      assert.match(messages.at(-1) ?? '',/DRY RUN \/ OFFLINE/,name);
      assert.match(messages.at(-1) ?? '',/No credentials loaded/,name);
    }
  } finally { process.argv=originalArgv; console.log=originalLog; }
});
test('synthetic downloads enforce cap before fetch, resume verified files and check disk before each concurrent file', async () => {
  await scratch(async dir=>{
    const objects=[{key:'a.webp',size:3,etag:'900150983cd24fb0d6963f7d28e17f72'},{key:'b.webp',size:3,etag:'900150983cd24fb0d6963f7d28e17f72'}];
    const manifest=inventory(objects,'r2','fixture');
    const args={target:dir,'max-bytes':'6','min-free-gb':'50',concurrency:'2'};
    let fetched=0; const reservations: number[]=[];
    const budget=async (_args: unknown,planned: number)=>{reservations.push(planned);};
    const fetchObject=async ()=>{fetched++; return (await import('node:stream')).Readable.from([Buffer.from('abc')]);};
    const originalLog=console.log; console.log=()=>{};
    try {
      await downloadObjects(manifest,args,fetchObject,budget);
      assert.equal(fetched,2); assert.ok(reservations.length>=5); assert.ok(reservations.some(n=>n>=6));
      await downloadObjects(manifest,args,fetchObject,budget); assert.equal(fetched,2);
      await downloadObjects(manifest,{...args,'max-bytes':'1'},fetchObject,budget); // zero new bytes on resume
      const capped=join(dir,'capped'); await mkdir(capped,{mode:0o700});
      await assert.rejects(downloadObjects(manifest,{...args,target:capped,'max-bytes':'2'},fetchObject,budget));
      const broken=join(dir,'broken'); await mkdir(broken,{mode:0o700});
      await assert.rejects(downloadObjects(manifest,{...args,target:broken},async ()=> (await import('node:stream')).Readable.from([Buffer.from('bad')]),budget));
      const refused=join(dir,'refused'); await mkdir(refused,{mode:0o700});
      await assert.rejects(downloadObjects(manifest,{...args,target:refused},fetchObject,async ()=>{throw new Error('capacity refused');}));
      assert.equal(fetched,2);
    } finally { console.log=originalLog; }
  });
});
