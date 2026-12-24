import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, cp, chmod, lstat, rm, writeFile, readFile, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { privateDir, assertPrivate, errorResult, ERROR_CODES, refuse, checkCapacity, GiB } from './common.mjs';
import { archivePreflight } from './archive-preflight.mjs';
import { main, verifyArchive, restoreArchive, decryptionReason } from './media-flow.mjs';
import { readPassphrase } from './r2-credentials.mjs';
const fixture=new URL('./fixtures/legacy-v1/',import.meta.url);
const disk=async()=>{};
const tool=()=>{};
async function scratch(fn: (dir:string)=>Promise<void>) {
  const root=await mkdtemp('/tmp/backup-preflight-');
  try { await cp(fixture,root,{recursive:true}); await chmod(root,0o700);
    // The pre-change ciphertext is stored as text because repository rules ignore *.gpg.
    const encoded=join(root,'chunk-000001.tar.gpg.base64');
    await writeFile(join(root,'chunk-000001.tar.gpg'),Buffer.from(await readFile(encoded,'utf8'),'base64'),{mode:0o600});
    await rm(encoded);
    for(const name of ['SHA256SUMS','archive-manifest.json','archive-summary.json','chunk-000001.tar.gpg']) await chmod(join(root,name),0o600);
    await fn(root);
  } finally { await rm(root,{recursive:true,force:true}); }
}
async function category(action:()=>Promise<unknown>,name:string) {
  await assert.rejects(action,(e:unknown)=>{ const result=errorResult(e); assert.equal(result.exitCode,ERROR_CODES[name]); assert.match(result.message,new RegExp('^'+name+':')); assert.doesNotMatch(result.message,/\/tmp\/|synthetic\.txt|synthetic fixture only|R2_SECRET/); return true; });
}
test('archive CLI preflight errors precede injected prompt and never alter archives',async()=>scratch(async dir=>{
  const argv=process.argv; let prompts=0;
  const run=async()=>main({prompt:async()=>{prompts++;throw new Error('prompt must not run');},checkDisk:disk,checkTool:tool});
  try {
    process.argv=['node','test','verify',join(dir,'missing')]; await category(run,'ARCHIVE_DIR_MISSING');
    process.argv=['node','test','verify',dir];
    const sums=await readFile(join(dir,'SHA256SUMS'));
    await rm(join(dir,'SHA256SUMS')); await category(run,'MANIFEST_MISSING');
    await writeFile(join(dir,'SHA256SUMS'),sums,{mode:0o600});
    await chmod(dir,0o755); await category(run,'PERMISSION_TOO_OPEN'); assert.equal((await lstat(dir)).mode&0o777,0o755); await chmod(dir,0o700);
    await chmod(join(dir,'SHA256SUMS'),0o400); await category(run,'PERMISSION_DENIED'); await chmod(join(dir,'SHA256SUMS'),0o600);
    await writeFile(join(dir,'SHA256SUMS'),sums.toString().replace(/^./,sums[0]===97?'b':'a')); await category(run,'CHECKSUM_MISMATCH');
    await writeFile(join(dir,'SHA256SUMS'),sums);
    await category(()=>main({prompt:async()=>{prompts++;},checkDisk:async()=>refuse('Capacity below reserve','INSUFFICIENT_DISK_SPACE'),checkTool:tool}),'INSUFFICIENT_DISK_SPACE');
    await category(()=>main({prompt:async()=>{prompts++;},checkDisk:disk,checkTool:()=>refuse('Tool missing','CONFIG_INVALID')}),'CONFIG_INVALID');
    const manifest=await readFile(join(dir,'archive-manifest.json'));
    await writeFile(join(dir,'archive-manifest.json'),'{broken'); await category(run,'CONFIG_INVALID');
    await writeFile(join(dir,'archive-manifest.json'),manifest);
    const uid=process.getuid;
    try { process.getuid=()=>uid()+1; await category(run,'PERMISSION_DENIED'); }
    finally {process.getuid=uid;}
    assert.equal(prompts,0); assert.deepEqual(await readFile(join(dir,'SHA256SUMS')),sums);
  } finally {process.argv=argv;}
}));
test('non-TTY refuses without writing a prompt; sanitized fallback and unique exit codes',async()=>{
  let writes=0;
  await category(()=>readPassphrase('secret prompt',{isTTY:false},{isTTY:false,write:()=>{writes++;}}),'TTY_REQUIRED');
  assert.equal(writes,0);
  assert.equal(new Set(Object.values(ERROR_CODES)).size,Object.keys(ERROR_CODES).length);
  const error=Object.assign(new RangeError('/tmp/private secret-key'),{code:'UNKNOWN'});
  assert.equal(errorResult(error).message,'UNEXPECTED_ERROR: Unexpected RangeError; details suppressed');
  assert.equal(errorResult(Object.assign(new Error('/tmp/private secret-key'),{code:'EACCES'})).exitCode,22);
  assert.throws(()=>checkCapacity({freeBytes:51*GiB,hostFreeGb:51,plannedBytes:2*GiB,maxBytes:3*GiB,minFreeGb:50}),e=>errorResult(e).exitCode===26);
});
test('new nested directories defeat restrictive umask; existing directories and symlinks stay unchanged',async()=>scratch(async dir=>{
  const mask=process.umask(0o777);
  try {await privateDir(join(dir,'run/staging/nested'));} finally {process.umask(mask);}
  for(const name of ['run','run/staging','run/staging/nested']) assert.equal((await lstat(join(dir,name))).mode&0o777,0o700);
  await mkdir(join(dir,'open'),{mode:0o755}); await chmod(join(dir,'open'),0o755);
  await assert.rejects(privateDir(join(dir,'open')),e=>{assert.equal(errorResult(e).message,"PERMISSION_TOO_OPEN: Required mode 700; fix: chmod 700 -- '<directory>'");return true;});
  await symlink(join(dir,'run'),join(dir,'link')); await category(()=>privateDir(join(dir,'link')),'PERMISSION_DENIED');
  await writeFile(join(dir,'open-file'),'synthetic',{mode:0o644}); await chmod(join(dir,'open-file'),0o644);
  await assert.rejects(assertPrivate(join(dir,'open-file')),e=>{assert.match(errorResult(e).message,/chmod 600 -- '<file>'/);return true;});
}));
test('pre-change v1 fixture verifies and restores without format migration',async()=>scratch(async dir=>{
  const before=await readFile(join(dir,'chunk-000001.tar.gpg'));
  await archivePreflight(dir,{checkDisk:disk,checkTool:tool});
  const secret=Buffer.from('synthetic fixture only');
  await verifyArchive(dir,secret);
  await category(()=>verifyArchive(dir,Buffer.from('wrong secret')),'DECRYPTION_FAILED');
  await assert.rejects((await import('./media-flow.mjs')).encryptChunk(dir,join(dir,'unused-list'),join(dir,'chunk-000001.tar.gpg'),secret),/already exists/);
  const target=join(dir,'restored');
  await restoreArchive(dir,secret,{sample:false,target,checkDisk:disk});
  assert.equal(await readFile(join(target,'synthetic.txt'),'utf8'),'synthetic legacy archive\n');
  assert.deepEqual(await readFile(join(dir,'chunk-000001.tar.gpg')),before);
  assert.match(decryptionReason('[GNUPG:] BAD_PASSPHRASE'),/wrong passphrase/);
  assert.match(decryptionReason('[GNUPG:] BADMDC'),/damaged/);
  assert.match(decryptionReason('[GNUPG:] DECRYPTION_FAILED'),/indistinguishable/);
}));
test('shell wrapper non-TTY reports missing archive before any secret prompt',async()=>{
  const proc=spawn('bash',['scripts/backup/media-archive.sh','verify','/tmp/synthetic-does-not-exist-secret'],{stdio:['ignore','pipe','pipe']});
  let stderr=''; proc.stderr.on('data',c=>{stderr+=c;});
  const code=await new Promise((resolve,reject)=>{proc.on('error',reject);proc.on('close',resolve);});
  assert.equal(code,20); assert.match(stderr,/ARCHIVE_DIR_MISSING/); assert.doesNotMatch(stderr,/passphrase|密語|\/tmp\//);
});
