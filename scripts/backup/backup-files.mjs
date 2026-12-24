// Local-only metadata scanner. Never opens env/config/credential files or media.
import { readdir, readFile, realpath, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { assertPrivate, readJson, refuse } from './common.mjs';
import { hashFile } from './objects.mjs';
export const quote = value => "'"+value.replaceAll("'", "'\\''")+"'";
export async function backupDirectories(root) {
  await assertPrivate(root,{directory:true});
  if(await realpath(root)!==resolve(root)) refuse('Backup root symlink refused');
  const dirs=[];
  async function walk(dir,depth) {
    if(depth>6) refuse('Backup directory nesting exceeds limit');
    await assertPrivate(dir,{directory:true});
    dirs.push(dir);
    for(const item of await readdir(dir,{withFileTypes:true})) {
      if(item.isSymbolicLink()) refuse('Backup tree symlink refused');
      if(!item.isDirectory() || /^(?:r2-objects|storage-objects|.*restored.*|.*staging.*|\.pgdata|\.git)$/.test(item.name)) continue;
      await walk(join(dir,item.name),depth+1);
    }
  }
  await walk(resolve(root),0);return dirs;
}
export async function encryptedSet(dir) {
  const names=await readdir(dir);
  if(!names.includes('SHA256SUMS')) return null;
  await assertPrivate(join(dir,'SHA256SUMS'));
  const ciphertext=[];
  for(const line of (await readFile(join(dir,'SHA256SUMS'),'utf8')).trim().split('\n')) {
    const m=/^([a-f0-9]{64}) [ *](public\.dump\.gpg|chunk-[0-9]{6}\.tar\.gpg)$/.exec(line);
    if(!m || ciphertext.includes(m[2])) refuse('Unsupported encrypted checksum list');
    await assertPrivate(join(dir,m[2]));
    if(await hashFile(join(dir,m[2]))!==m[1]) refuse('Encrypted counterpart checksum mismatch');
    ciphertext.push(m[2]);
  }
  const actual=names.filter(n=>n.endsWith('.gpg')||n.endsWith('.partial'));
  if(actual.length!==ciphertext.length || actual.some(n=>!ciphertext.includes(n))) refuse('Incomplete encrypted set');
  const database=ciphertext.length===1 && ciphertext[0]==='public.dump.gpg';
  if(!database && ciphertext.some(n=>!n.startsWith('chunk-'))) refuse('Mixed encrypted formats');
  let manifest;
  const metadata=['SHA256SUMS'];
  if(!database) {
    manifest=await readJson(join(dir,'archive-manifest.json'));
    const summary=await readJson(join(dir,'archive-summary.json'));
    if(!Array.isArray(manifest.chunks) || manifest.chunks.length!==ciphertext.length || summary.chunks!==ciphertext.length) refuse('Encrypted manifest mismatch');
    const chunks=new Set();
    for(const chunk of manifest.chunks) {
      if(!/^chunk-[0-9]{6}$/.test(chunk.name) || chunks.has(chunk.name) || !ciphertext.includes(chunk.name+'.tar.gpg') || !Array.isArray(chunk.objects)) refuse('Encrypted chunk mismatch');
      chunks.add(chunk.name);
    }
    metadata.push('archive-manifest.json','archive-summary.json',...names.filter(n=>/^chunk-[0-9]{6}\.files$/.test(n)));
  }
  // Only allowlisted metadata; never copy arbitrary JSON, receipts, SQL or configs.
  metadata.push(...names.filter(n=>/^(?:r2-inventory|storage-inventory|sha256-manifest|backup-manifest)\.json$/.test(n)));
  for(const name of metadata) await assertPrivate(join(dir,name));
  return {dir,database,manifest,files:[...ciphertext,...metadata].map(n=>join(dir,n))};
}
export async function plainFiles(dir) {
  const files=[];let newest=0;
  async function walk(path,prefix='') {
    const ds=await assertPrivate(path,{directory:true});newest=Math.max(newest,ds.mtimeMs);
    for(const item of await readdir(path,{withFileTypes:true})) {
      const p=join(path,item.name),key=prefix+item.name;
      if(item.isDirectory()) await walk(p,key+'/');
      else {const s=await assertPrivate(p);newest=Math.max(newest,s.mtimeMs);files.push({path:p,key,size:s.size});}
    }
  }
  await walk(dir);return {files,newest};
}
export async function exists(path) {try {await lstat(path);return true;} catch(e) {if(e.code==='ENOENT') return false;throw e;}}
