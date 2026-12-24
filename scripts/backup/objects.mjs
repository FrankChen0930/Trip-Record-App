import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, rm, open } from 'node:fs/promises';
import { safeKey, refuse, safeDestination, guardedReserve, BackupError, limits, numberOption, atomicReplace } from './common.mjs';
export function kindFor(key) { return /_thumb\.webp$/i.test(key) ? 'thumbnail' : /\.(mp4|mov)$/i.test(key) ? 'video' : /\.(webp|jpe?g|png|gif)$/i.test(key) ? 'original' : 'other'; }
export function normalizeEtag(etag) { return (etag ?? '').replaceAll('"','').toLowerCase(); }
export function singlePartMd5(etag) { const e = normalizeEtag(etag); return /^[a-f0-9]{32}$/.test(e) ? e : null; }
export function inventory(objects, provider, bucket) {
  const keys = new Set(); const byKind = {original:{count:0,bytes:0},thumbnail:{count:0,bytes:0},video:{count:0,bytes:0},other:{count:0,bytes:0}};
  let bytes = 0;
  for (const object of objects) {
    safeKey(object.key);
    if (object.etag!=null && (typeof object.etag!=='string' || /[\x00-\x1f\x7f]/.test(object.etag))) refuse('Invalid inventory ETag');
    if (/\.(partial|part|receipt\.json)$/.test(object.key)) refuse('Inventory key uses reserved download suffix');
    if (keys.has(object.key) || !Number.isSafeInteger(object.size) || object.size < 0) refuse('Invalid or duplicate inventory object');
    keys.add(object.key); bytes += object.size;
    if (!Number.isSafeInteger(bytes)) refuse('Inventory byte total exceeds safe integer range');
    const kind = byKind[kindFor(object.key)]; kind.count++; kind.bytes += object.size;
  }
  for (const key of keys) {
    const segments=key.split('/'); segments.pop();
    while (segments.length) { if (keys.has(segments.join('/'))) refuse('Inventory file/directory collision'); segments.pop(); }
  }
  return {version:1,provider,bucket,objects,count:objects.length,bytes,by_kind:byKind,multipart_count:objects.filter(o => /-[1-9][0-9]*$/.test(normalizeEtag(o.etag))).length};
}
export function validateInventory(manifest, provider, bucket) {
  if (manifest.version !== 1 || manifest.provider !== provider || manifest.bucket !== bucket || !Array.isArray(manifest.objects)) refuse('Inventory provider/bucket mismatch');
  const fresh = inventory(manifest.objects,provider,bucket);
  if (fresh.count !== manifest.count || fresh.bytes !== manifest.bytes) refuse('Inventory totals mismatch');
  return fresh;
}
export async function hashFile(path, algorithm = 'sha256') {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
export async function fileVerified(path, object) {
  try {
    const s = await lstat(path);
    if (!s.isFile() || s.size !== object.size) return false;
    const md5 = singlePartMd5(object.etag);
    // Multipart/no-etag resume needs an existing local SHA-256 receipt, not size alone.
    if (md5) return await hashFile(path,'md5') === md5;
    if ((await lstat(`${path}.receipt.json`)).isSymbolicLink()) return false;
    const receipt = JSON.parse(await (await import('node:fs/promises')).readFile(`${path}.receipt.json`,'utf8'));
    return receipt.size === object.size && receipt.etag === normalizeEtag(object.etag) && receipt.sha256 === await hashFile(path);
  } catch { return false; }
}
export async function downloadObjects(manifest, args, fetchObject, checkDisk = guardedReserve) {
  const {maxBytes} = limits(args);
  const concurrency = numberOption(args.concurrency ?? '4','--concurrency',{integer:true,min:1});
  if (concurrency > 8) refuse('--concurrency maximum is 8');
  let next=0, attempted=0, consumed=0, failed=false, downloaded=0, resumed=0;
  const root=args.target, pending=[];
  await checkDisk(args,0);
  for (const object of manifest.objects) {
    const path=await safeDestination(root,object.key);
    if (await fileVerified(path,object)) resumed++;
    else pending.push({object,path});
  }
  let remaining=pending.reduce((sum,{object})=>sum+object.size+16384,0);
  await checkDisk(args,remaining);
  async function worker() {
    while (!failed && next<pending.length) {
      const {object,path}=pending[next++];
      const part=path+'.partial';
      try {
        for (let attempt=0;attempt<3;attempt++) {
          if (failed) return;
          if (attempted+object.size>maxBytes) refuse('Per-run retry byte budget exceeded; repeat to resume');
          attempted+=object.size;
          await checkDisk(args,remaining);
          await rm(part,{force:true});
          let written=0;
          try {
            const source=await fetchObject(object);
            const partHandle=await open(part,'wx',0o600);
            try {
              for await (const chunk of source) {
                if (failed) refuse('Download stopped; repeat to resume');
                if (written+chunk.length>object.size) throw new Error('Object size limit exceeded');
                await checkDisk(args,remaining);
                await partHandle.writeFile(chunk);
                written+=chunk.length;
                remaining-=chunk.length;
              }
            } finally { await partHandle.close(); }
            if (written!==object.size) throw new Error('Size mismatch');
            const md5=singlePartMd5(object.etag);
            if (md5 && await hashFile(part,'md5')!==md5) throw new Error('MD5 mismatch');
            await atomicReplace(part,path);
            const receiptPath=await safeDestination(root,object.key+'.receipt.json');
            await rm(receiptPath,{force:true});
            const handle=await open(receiptPath,'wx',0o600);
            try { await handle.writeFile(JSON.stringify({size:object.size,etag:normalizeEtag(object.etag),sha256:await hashFile(path),remote_md5_verified:!!md5})+'\n'); }
            finally { await handle.close(); }
            remaining-=16384;
            await checkDisk(args,remaining);
            consumed+=object.size; downloaded++;
            console.log(JSON.stringify({downloaded,resumed,bytes_written:consumed,progress_percent:manifest.count?Math.floor((downloaded+resumed)*100/manifest.count):100}));
            break;
          } catch (e) {
            remaining+=written;
            await rm(part,{force:true});
            if (e instanceof BackupError) throw e;
            if (attempt===2) refuse('Download failed after retries (details suppressed)');
          }
        }
      } catch(e) { failed=true; await rm(part,{force:true}); throw e; }
    }
  }
  const results=await Promise.allSettled(Array.from({length:concurrency},worker));
  const report={downloaded,resumed,bytes_written:consumed,attempted_bytes:attempted,status:failed?'stopped':'download verified'};
  console.log(JSON.stringify(report));
  for (const result of results) if (result.status==='rejected') throw result.reason;
  return report;
}

export function summary(manifest) {
  const by_prefix_shape={trip_day:{count:0,bytes:0},covers:{count:0,bytes:0},flat:{count:0,bytes:0},other_nested:{count:0,bytes:0}};
  for (const o of manifest.objects) {
    const shape=/^trips\/[^/]+\/day[0-9]+\/[^/]+$/.test(o.key)?'trip_day':/^covers\/[^/]+$/.test(o.key)?'covers':o.key.includes('/')?'other_nested':'flat';
    by_prefix_shape[shape].count++; by_prefix_shape[shape].bytes+=o.size;
  }
  return {count:manifest.count,bytes:manifest.bytes,by_kind:manifest.by_kind,by_prefix_shape,multipart_count:manifest.multipart_count};
}
