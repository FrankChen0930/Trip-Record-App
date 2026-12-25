import { validateBackupOptions } from './cli-options.mjs';
// Local-only media archive operations. No cloud credentials are required here.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { readFile, writeFile, readdir, rename, rm, mkdtemp, chmod, lstat, realpath } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { randomInt } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { archivePreflight, privateTree } from './archive-preflight.mjs';
import { prepare, verifyChecksums } from './media-archive.mjs';
import { readPassphrase, sendPassphrase, spawnGpg } from './r2-credentials.mjs';
import { hashFile } from './objects.mjs';
import { entry, refuse, readJson, writeJson, safeDestination, safeKey, privateDir, guardedReserve, guardedBudget, configure, numberOption, requireTool, BackupError } from './common.mjs';

const gpgArgs=['--no-options','--batch','--no-tty','--quiet','--no-symkey-cache','--pinentry-mode','loopback','--passphrase-fd','3','--status-fd','4'];
function child(command,args,passphrase) {
  const options={stdio:['pipe','pipe','ignore',...(passphrase?['pipe','pipe']:[])]};
  const proc=command==='gpg'?spawnGpg(args,options):spawn(command,args,options);
  let status='';
  if(command==='gpg' && passphrase) proc.stdio[4].on('data',data=> { status=(status+data.toString()).slice(-16384); });
  const done=new Promise((res,rej)=> {
    proc.on('error',()=>rej(new BackupError('Local archive tool could not start','CONFIG_INVALID')));
    proc.on('close',code=>code===0?res():rej(new BackupError(command==='gpg'?'GPG '+decryptionReason(status):'Archive tool failed',command==='gpg'?'DECRYPTION_FAILED':'CONFIG_INVALID')));
  });
  // Attach immediately: a failed child must never become an unhandled rejection.
  done.catch(()=>{});
  if (passphrase) {
    sendPassphrase(proc.stdio[3],passphrase);
  }
  return {proc,done};
}
export async function encryptChunk(input,list,dest,passphrase) {
  try { await lstat(dest); refuse('Archive ciphertext already exists; use a fresh directory'); }
  catch(e) { if(e.code!=='ENOENT') throw e; }
  const tar=child('tar',['--format=ustar','--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner','--mode=600','--no-recursion','-C',input,'--null','--verbatim-files-from','-T',list,'-cf','-']);
  const gpg=child('gpg',[...gpgArgs,'--symmetric','--cipher-algo','AES256','--compress-algo','none','--s2k-count','65011712'],passphrase);
  tar.proc.stdin.end();
  const results=await Promise.allSettled([pipeline(tar.proc.stdout,gpg.proc.stdin),pipeline(gpg.proc.stdout,createWriteStream(dest+'.partial',{flags:'wx',mode:0o600})),tar.done,gpg.done]);
  if (results.some(r=>r.status==='rejected')) refuse('Archive encryption failed; preserve staging and use a fresh archive directory');
  await rename(dest+'.partial',dest);
}
async function decryptTar(cipher,passphrase,args,collect=false) {
  const gpg=child('gpg',[...gpgArgs,'--decrypt',cipher],passphrase);
  // Consume all padding through EOF so GPG can validate its final integrity packet.
  const tar=child('tar',['--ignore-zeros',...args]);
  gpg.proc.stdin.end();
  const chunks=[];
  tar.proc.stdout.on('data',chunk=> { if(collect) chunks.push(chunk); });
  const results=await Promise.allSettled([pipeline(gpg.proc.stdout,tar.proc.stdin),gpg.done,tar.done]);
  if(results[1].status==='rejected') throw results[1].reason;
  if (results.some(r=>r.status==='rejected')) refuse('Archive decrypt/tar verification failed','DECRYPTION_FAILED');
  return Buffer.concat(chunks).toString('utf8');
}
export function decryptionReason(status) {
  if(/\bBAD_PASSPHRASE\b/.test(status)) return 'wrong passphrase';
  if(/\bBADMDC\b|\bNODATA\b/.test(status)) return 'damaged encrypted file';
  return 'decryption failed (wrong passphrase or damaged file; indistinguishable)';
}
export async function verifyArchive(dir,passphrase) {
  await verifyChecksums(dir);
  const manifest=await readJson(join(dir,'archive-manifest.json'));
  let count=0;
  for(const chunk of manifest.chunks) {
    if (!/^chunk-[0-9]{6}$/.test(chunk.name)) refuse('Invalid chunk name');
    const expected=chunk.objects.flatMap(o=>[safeKey(o.key),safeKey(o.key+'.receipt.json')]);
    const listing=await decryptTar(join(dir,chunk.name+'.tar.gpg'),passphrase,['--list','--verbose','--numeric-owner','--full-time','--quoting-style=literal','-f','-'],true);
    const actual=listing.split('\n').filter(Boolean).map((line,index)=> {
      // Refuse links, directories and special files before any extraction.
      const match=/^-[rwxStTs-]{9}\s+[0-9]+\/[0-9]+\s+([0-9]+)\s+[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)? (.*)$/.exec(line);
      if(!match) refuse('Archive contains unsupported entries');
      const size=Number(match[1]);
      if(index%2===0 && size!==chunk.objects[Math.floor(index/2)]?.size) refuse('Archive object size mismatch');
      if(index%2===1 && size>4096) refuse('Archive receipt exceeds limit');
      return match[2];
    });
    if (JSON.stringify(actual)!==JSON.stringify(expected)) refuse('Archive listing differs from manifest');
    count+=chunk.objects.length;
  }
  if (manifest.chunks.length!==(await readJson(join(dir,'archive-summary.json'))).chunks) refuse('Manifest chunk count mismatch');
  console.log(JSON.stringify({objects:count,chunks:manifest.chunks.length,status:'checksums + decrypt listing verified'}));
  return manifest;
}
export async function restoreArchive(dir,passphrase,{sample=true,target,checkDisk=guardedReserve}={}) {
  process.umask(0o077);
  const manifest=await verifyArchive(dir,passphrase);
  if (!manifest.chunks.length) refuse('No chunk available for restore test');
  const selected=sample?[manifest.chunks[randomInt(manifest.chunks.length)]]:manifest.chunks;
  let temp;
  if (sample) { temp=await mkdtemp(join(dir,'.restore-sample-')); await chmod(temp,0o700); await privateDir(temp); }
  else {
    if(!target) refuse('Full restore requires --target (fresh private directory)');
    await privateDir(target);
    if((await readdir(target)).length) refuse('Restore target must be empty');
    temp=target;
  }
  let checked=0;
  try {
    await checkDisk({target:temp},selected.flatMap(c=>c.objects).reduce((n,o)=>n+o.size+16384,0));
    for(const chunk of selected) {
      await decryptTar(join(dir,chunk.name+'.tar.gpg'),passphrase,['--extract','--no-same-owner','--no-same-permissions','-C',temp,'-f','-']);
      const picks=new Set();
      while(sample && picks.size<Math.min(5,chunk.objects.length)) picks.add(randomInt(chunk.objects.length));
      const objects=sample?[...picks].map(i=>chunk.objects[i]):chunk.objects;
      for(const o of objects) {
        const path=await safeDestination(temp,o.key);
        if (!(await lstat(path)).isFile() || (await lstat(path)).size!==o.size || await hashFile(path)!==o.sha256) refuse('Restored SHA-256 mismatch');
        checked++;
      }
    }
    const report={chunks:selected.length,checked_objects:checked,status:sample?'restore verified (sample)':'restore verified (full local)'};
    console.log(JSON.stringify(report));
    return report;
  } finally { if(sample) await rm(temp,{recursive:true,force:true}); }
}
export async function removeStaging(dir,input,passphrase) {
  const manifest=await verifyArchive(dir,passphrase);
  const actual=await realpath(input);
  if(actual!==resolve(input) || actual!==manifest.input || dirname(actual)!==dirname(resolve(dir)) || actual===resolve(dir)) refuse('Staging must match the original sibling input directory');
  await privateDir(actual);
  // Only the explicitly named local staging directory is removed.
  await rm(actual,{recursive:true});
  console.log(JSON.stringify({status:'local plaintext staging removed'}));
}
export function parseMediaArgs(argv) {
  const [command,...rest]=argv;
  const {values:args,positionals}=parseArgs({args:rest,allowPositionals:true,strict:true,options:{config:{type:'string'},input:{type:'string'},manifest:{type:'string'},target:{type:'string'},'max-bytes':{type:'string'},'chunk-bytes':{type:'string'},'remove-staging':{type:'boolean'}}});
  const dir=resolve(positionals[0]??args.target??'.');
  if (!['encrypt','verify','sample-restore','restore'].includes(command)) refuse('Use encrypt, verify, sample-restore or restore');
  if(positionals.length>1 || (command==='encrypt' && positionals.length)) refuse('Invalid positional arguments');
  if(command!=='encrypt' && !positionals[0]) refuse('Explicit archive directory required');
  if(args['remove-staging'] && command!=='verify') refuse('--remove-staging is available only with verify');
  if(command==='encrypt') validateBackupOptions('media-archive',args);
  if(command==='restore') {
    if(!args.config || !args.target) refuse('Restore config and target required');
  }
  if(args['remove-staging'] && !args.input) refuse('--remove-staging requires --input');
  return {command,args,dir};
}
export async function main({prompt=readPassphrase,checkDisk=guardedReserve,checkTool=requireTool}={}) {
  process.umask(0o077);
  const {command,args,dir}=parseMediaArgs(process.argv.slice(2));
  let passphrase;
  try {
    if(command==='encrypt') {
      checkTool('gpg'); checkTool('tar');
      if(!args.input || !args.manifest || !args.target) refuse('Input, manifest and target required');
      await privateTree(resolve(args.input));
      await prepare(args);
      passphrase=await prompt('媒體封存密語（可與憑證密語不同）：');
      const confirm=await prompt('再次輸入媒體封存密語：');
      const same=passphrase.equals(confirm); confirm.fill(0);
      if(!same) refuse('Passphrases differ');
      const names=(await readdir(dir)).filter(n=>/^chunk-[0-9]{6}\.files$/.test(n)).sort();
      const source=await readJson(args.manifest);
      const byKey=new Map(source.objects.map(o=>[o.key,o]));
      const chunks=[];
      for(const file of names) {
        const keys=(await readFile(join(dir,file),'utf8')).split('\0').filter(Boolean).filter((_,i)=>i%2===0);
        const objects=[];
        for(const key of keys) {
          const o=byKey.get(key);
          objects.push({...o,sha256:await hashFile(await safeDestination(resolve(args.input),key))});
        }
        chunks.push({name:file.slice(0,-6),objects});
      }
      await writeJson(join(dir,'archive-manifest.json'),{version:1,input:resolve(args.input),chunks});
      let spent=0;
      const budget=numberOption(args['max-bytes'],'--max-bytes',{integer:true,min:1});
      for(const chunk of chunks) {
        const estimate=chunk.objects.reduce((n,o)=>n+o.size+16384,1048576);
        await guardedBudget(args,estimate,spent);
        const dest=join(dir,chunk.name+'.tar.gpg');
        await encryptChunk(resolve(args.input),join(dir,chunk.name+'.files'),dest,passphrase);
        spent+=(await lstat(dest)).size;
        if(spent>budget) refuse('Archive byte budget exceeded; staging preserved');
      }
      const sums=[];
      for(const chunk of chunks) sums.push(`${await hashFile(join(dir,chunk.name+'.tar.gpg'))}  ${chunk.name}.tar.gpg`);
      await writeFile(join(dir,'SHA256SUMS'),sums.join('\n')+'\n',{flag:'wx',mode:0o600});
      await verifyArchive(dir,passphrase);
    } else {
      await archivePreflight(dir,{checkDisk,checkTool});
      if(args['remove-staging']) {
        if(!args.input) refuse('--remove-staging requires --input');
        await privateTree(resolve(args.input));
        const manifest=await readJson(join(dir,'archive-manifest.json'));
        if(resolve(args.input)!==manifest.input || dirname(resolve(args.input))!==dirname(dir) || resolve(args.input)===dir) refuse('Staging must match original sibling input');
      }
      // Create/check restore target only after the archive has passed preflight.
      if(command==='restore') {
        await configure(args,{dataTarget:true});
        if(resolve(args.target)===dir || resolve(args.target).startsWith(dir+'/')) refuse('Restore target must differ from archive');
        if((await readdir(args.target)).length) refuse('Restore target must be empty');
      }
      if(command!=='verify') await archivePreflight(dir,{command,target:command==='restore'?args.target:dir,checkDisk,checkTool});
      passphrase=await prompt('媒體封存密語：');
      if(command==='verify') {
        if(args['remove-staging']) {
          if(!args.input) refuse('--remove-staging requires --input');
          await removeStaging(dir,args.input,passphrase);
        } else await verifyArchive(dir,passphrase);
      } else {
        await restoreArchive(dir,passphrase,{sample:command==='sample-restore',target:args.target});
      }
    }
  } finally {passphrase?.fill(0);}
}
entry(import.meta,main);
