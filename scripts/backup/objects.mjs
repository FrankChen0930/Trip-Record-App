import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat, rm, open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { safeKey, refuse, safeDestination, diskBudget, limits, numberOption, atomicReplace } from './common.mjs';
export function kindFor(key) { return /_thumb\.webp$/i.test(key) ? 'thumb' : /\.(mp4|mov|webm|m4v)$/i.test(key) ? 'video' : 'image'; }
export function normalizeEtag(etag) { return (etag ?? '').replaceAll('"','').toLowerCase(); }
export function singlePartMd5(etag) { const e = normalizeEtag(etag); return /^[a-f0-9]{32}$/.test(e) ? e : null; }
export function inventory(objects, provider, bucket) {
  const keys = new Set(); const byKind = {image:{count:0,bytes:0},thumb:{count:0,bytes:0},video:{count:0,bytes:0}};
  let bytes = 0;
  for (const object of objects) {
    safeKey(object.key);
    if (/\.(part|receipt\.json)$/.test(object.key)) refuse('Inventory key uses reserved download suffix');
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
    const s = await stat(path);
    if (!s.isFile() || s.size !== object.size) return false;
    const md5 = singlePartMd5(object.etag);
    // Multipart/no-etag resume needs an existing local SHA-256 receipt, not size alone.
    if (md5) return await hashFile(path,'md5') === md5;
    const receipt = JSON.parse(await (await import('node:fs/promises')).readFile(`${path}.receipt.json`,'utf8'));
    return receipt.size === object.size && receipt.etag === normalizeEtag(object.etag) && receipt.sha256 === await hashFile(path);
  } catch { return false; }
}
export async function downloadObjects(manifest, args, fetchObject, checkDisk = diskBudget) {
  const {maxBytes} = limits(args);
  if (manifest.bytes > maxBytes) refuse('Inventory exceeds --max-bytes');
  const concurrency = numberOption(args.concurrency ?? '2','--concurrency',{integer:true,min:1});
  if (concurrency > 8) refuse('--concurrency maximum is 8');
  let next=0, consumed=0, reserved=0, failed=false, downloaded=0, resumed=0;
  const root = args.target;
  async function worker() {
    while (!failed && next < manifest.objects.length) {
      const object = manifest.objects[next++];
      let part; let didReserve=false;
      try {
        const path = await safeDestination(root,object.key);
        if (await fileVerified(path,object)) { resumed++; continue; }
        // Reserve synchronously before awaiting, so concurrent files are all budgeted.
        reserved += object.size; didReserve=true;
        await checkDisk(args,reserved,consumed);
        part = `${path}.part`;
        // No partial-byte continuation: restart interrupted file, resume verified whole files.
        await rm(part,{force:true});
        const source = await fetchObject(object);
        let written=0;
        const limit = new Transform({transform(chunk,encoding,callback) {
          written += chunk.length;
          if (written > object.size) callback(new Error('Object size limit exceeded')); else callback(null,chunk);
        }});
        await pipeline(source instanceof Readable ? source : Readable.from(source),limit,createWriteStream(part,{flags:'wx',mode:0o600}));
        if (written !== object.size) refuse('Downloaded object size mismatch');
        const md5 = singlePartMd5(object.etag);
        if (md5 && await hashFile(part,'md5') !== md5) refuse('Downloaded object MD5 mismatch');
        await atomicReplace(part,path);
        const receiptPath = await safeDestination(root,object.key+'.receipt.json');
        await rm(receiptPath,{force:true});
        const handle = await open(receiptPath,'wx',0o600);
        try { await handle.writeFile(JSON.stringify({size:object.size,etag:normalizeEtag(object.etag),sha256:await hashFile(path),remote_md5_verified:!!md5})+'\n'); } finally { await handle.close(); }
        consumed += object.size; downloaded++;
      } catch (e) { failed=true; if (part) await rm(part,{force:true}); throw e; }
      finally { if (didReserve) reserved -= object.size; }
    }
  }
  const results = await Promise.allSettled(Array.from({length:concurrency},worker));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  console.log(JSON.stringify({downloaded,resumed,bytes_written:consumed,remote_integrity:'size + single-part MD5 only; multipart uses local SHA-256 receipt'}));
}
