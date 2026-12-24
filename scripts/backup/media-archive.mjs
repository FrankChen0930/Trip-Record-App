import { join, resolve } from 'node:path';
import { readFile, writeFile, readdir, lstat, realpath, rm, rename } from 'node:fs/promises';
import { cli, configure, entry, readJson, writeJson, refuse, safeDestination, numberOption, guardedBudget, planCapacity, assertPrivate } from './common.mjs';
import { inventory, fileVerified, hashFile } from './objects.mjs';
export function chunkEntries(objects, limit) {
  if (!Number.isSafeInteger(limit) || limit<10240 || limit>2*1024**3) refuse('Chunk limit must be 10 KiB..2 GiB');
  const chunks=[]; let chunk=[],bytes=10240;
  for (const o of [...objects].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)) {
    // Two USTAR entries: object + private SHA receipt. Bound receipt to 4 KiB.
    const cost=512+Math.ceil(o.size/512)*512+512+4096;
    if (cost+10240>limit) refuse('Object exceeds chunk limit; increase limit up to 2 GiB');
    if (bytes+cost>limit) {chunks.push(chunk);chunk=[];bytes=10240;}
    chunk.push(o);bytes+=cost;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}
export async function prepare(args) {
  await configure(args,{dataTarget:true});
  await assertPrivate(args.manifest,{missing:'MANIFEST_MISSING'});
  const m=await readJson(args.manifest); const manifest=inventory(m.objects,m.provider,m.bucket);
  if (manifest.count!==m.count || manifest.bytes!==m.bytes) refuse('Inventory mismatch');
  const input=resolve(args.input);
  if (!input.startsWith(resolve(args.target,'..')+'/') && input!==resolve(args.target,'..')) refuse('Input must be in the same private backup set');
  const inputStat=await lstat(input);
  if (!inputStat.isDirectory() || inputStat.isSymbolicLink() || (inputStat.mode & 0o077) || await realpath(input)!==input) refuse('Input must be a private real directory');
  if (args.target===input || args.target.startsWith(input+'/')) refuse('Archive target must be outside input');
  if ((await readdir(args.target)).length) refuse('Archive target must be a fresh empty directory');
  await guardedBudget(args,planCapacity(manifest.bytes,manifest.count).total_bytes);
  for (const o of manifest.objects) {
    const path=await safeDestination(input,o.key);
    if (!await fileVerified(path,o)) refuse('Archive requires verified objects');
    // Single-part resume can be verified by MD5 without receipt: create one here.
    const receipt={size:o.size,etag:(o.etag??'').replaceAll('"','').toLowerCase(),sha256:await hashFile(path)};
    let old;
    try { old=JSON.parse(await readFile(path+'.receipt.json','utf8')); } catch { /* create below */ }
    if (!old) {
      const dest=await safeDestination(input,o.key+'.receipt.json');
      const temp=await safeDestination(input,o.key+'.receipt.json.partial');
      await rm(temp,{force:true}); await writeJson(temp,receipt); await rename(temp,dest);
    }
    else if (old.sha256!==receipt.sha256) refuse('Receipt mismatch');
    if ((await readFile(path+'.receipt.json')).length>4096) refuse('Receipt too large');
  }
  const chunks=chunkEntries(manifest.objects,numberOption(args['chunk-bytes']??String(2*1024**3),'--chunk-bytes',{integer:true,min:10240}));
  for (let i=0;i<chunks.length;i++) {
    const name=`chunk-${String(i+1).padStart(6,'0')}`;
    await writeFile(join(args.target,name+'.files'),Buffer.from(chunks[i].flatMap(o=>[o.key,o.key+'.receipt.json']).join('\0')+'\0'),{flag:'wx',mode:0o600});
  }
  await writeJson(join(args.target,'archive-summary.json'),{chunks:chunks.length,count:manifest.count,bytes:manifest.bytes});
  console.log(JSON.stringify({chunks:chunks.length,count:manifest.count,bytes:manifest.bytes,status:'verified for packing'}));
}
export async function verifyChecksums(dir) {
  await assertPrivate(dir,{directory:true,missing:'ARCHIVE_DIR_MISSING'});
  await assertPrivate(join(dir,'SHA256SUMS'),{missing:'MANIFEST_MISSING'});
  const lines=(await readFile(join(dir,'SHA256SUMS'),'utf8')).trim().split('\n').filter(Boolean);
  const seen=new Set();
  for (const line of lines) {
    const m=/^([a-f0-9]{64})  (chunk-[0-9]{6}\.tar\.gpg)$/.exec(line);
    if (!m || seen.has(m[2])) refuse('Invalid archive checksum manifest');
    seen.add(m[2]);
    await assertPrivate(join(dir,m[2]),{missing:'MANIFEST_MISSING'});
    if (await hashFile(join(dir,m[2]))!==m[1]) refuse('Ciphertext checksum failed');
  }
  const actual=(await readdir(dir)).filter(n=>n.endsWith('.gpg')||n.endsWith('.partial'));
  if (actual.length!==seen.size || actual.some(n=>!seen.has(n))) refuse('Incomplete/unlisted ciphertext');
  const summary=await readJson(join(dir,'archive-summary.json'));
  if (!summary || !Number.isSafeInteger(summary.chunks)) refuse('Invalid archive summary');
  if (summary.chunks!==seen.size) refuse('Archive chunk count mismatch');
  console.log(JSON.stringify({chunks:seen.size,status:'checksum verified'}));
}
export async function main() {
  if (process.argv[2]==='checksums') return verifyChecksums(process.argv[3]);
  const args=cli({input:{type:'string'},manifest:{type:'string'},'chunk-bytes':{type:'string'}});
  await prepare(args);
}
entry(import.meta,main);
