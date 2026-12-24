// Read-only checks performed before requesting any secret. No cloud access.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPrivate, readJson, refuse, requireTool, guardedReserve, safeKey } from './common.mjs';
import { verifyChecksums } from './media-archive.mjs';

export async function privateTree(dir) {
  await assertPrivate(dir,{directory:true,missing:'ARCHIVE_DIR_MISSING'});
  for(const item of await readdir(dir,{withFileTypes:true})) {
    const path=join(dir,item.name);
    if(item.isDirectory()) await privateTree(path);
    else await assertPrivate(path);
  }
}
export async function archivePreflight(dir,{command='verify',target,checkDisk=guardedReserve,checkTool=requireTool}={}) {
  await assertPrivate(dir,{directory:true,missing:'ARCHIVE_DIR_MISSING'});
  for(const name of ['SHA256SUMS','archive-manifest.json','archive-summary.json']) await assertPrivate(join(dir,name),{missing:'MANIFEST_MISSING'});
  const manifest=await readJson(join(dir,'archive-manifest.json'));
  if(!manifest || (manifest.version!==undefined && manifest.version!==1) || !Array.isArray(manifest.chunks)) refuse('Invalid archive manifest');
  const names=new Set(),keys=new Set(); let bytes=0;
  for(const chunk of manifest.chunks) {
    if(!chunk || !/^chunk-[0-9]{6}$/.test(chunk.name) || names.has(chunk.name) || !Array.isArray(chunk.objects)) refuse('Invalid archive chunks');
    names.add(chunk.name);
    for(const object of chunk.objects) {
      if(!object || typeof object!=='object') refuse('Invalid archive object');
      safeKey(object.key);
      if(keys.has(object.key)||keys.has(object.key+'.receipt.json') || object.key.endsWith('.receipt.json') || !Number.isSafeInteger(object.size)||object.size<0||!/^[a-f0-9]{64}$/.test(object.sha256)) refuse('Invalid archive object');
      keys.add(object.key); bytes+=object.size+16384;
      if(!Number.isSafeInteger(bytes)) refuse('Invalid archive size');
    }
    await assertPrivate(join(dir,chunk.name+'.tar.gpg'),{missing:'MANIFEST_MISSING'});
  }
  await privateTree(dir);
  await verifyChecksums(dir);
  const sums=(await readdir(dir)).filter(n=>/^chunk-[0-9]{6}\.tar\.gpg$/.test(n));
  if(sums.length!==names.size || sums.some(n=>!names.has(n.slice(0,-8)))) refuse('Manifest ciphertext mismatch','CHECKSUM_MISMATCH');
  checkTool('gpg'); checkTool('tar');
  // Listing streams in memory; restoring reserves all possible selected bytes.
  await checkDisk({target:target??dir},command==='verify'?0:bytes);
  return manifest;
}
