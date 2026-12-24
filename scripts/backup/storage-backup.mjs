import { Readable } from 'node:stream';
import { join } from 'node:path';
import { cli, credentials, dryRun, entry, required, refuse, writeJson } from './common.mjs';
import { inventory, downloadObjects } from './objects.mjs';
export function storageBase(value) {
  let url; try { url=new URL(value); } catch { refuse('BACKUP_SUPABASE_URL: invalid'); }
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || (local && !['http:','https:'].includes(url.protocol)) || url.username || url.password || url.search || url.hash || url.pathname !== '/') refuse('BACKUP_SUPABASE_URL: invalid');
  return url.origin;
}
export async function main() {
  const args=cli({download:{type:'boolean',default:false},concurrency:{type:'string',default:'2'}});
  if (dryRun(args,'read-only Supabase Storage trip-covers recursive inventory; --download enables guarded download')) return;
  const env=await credentials(args['env-file']); required(env,['BACKUP_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY']);
  const base=storageBase(env.BACKUP_SUPABASE_URL);
  const headers={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'};
  const objects=[]; const visited=new Set();
  async function list(prefix='') {
    if (visited.has(prefix) || visited.size > 10000) refuse('Storage folder cycle/limit');
    visited.add(prefix);
    for (let offset=0;;offset+=1000) {
      const response=await fetch(`${base}/storage/v1/object/list/trip-covers`,{method:'POST',headers,redirect:'error',body:JSON.stringify({prefix,offset,limit:1000,sortBy:{column:'name',order:'asc'}}),signal:AbortSignal.timeout(60000)});
      if (!response.ok) refuse('Storage listing failed');
      const page=await response.json();
      if (!Array.isArray(page)) refuse('Storage listing invalid');
      for (const item of page) {
        if (typeof item.name !== 'string') refuse('Storage object name invalid');
        const key=prefix ? `${prefix}/${item.name}` : item.name;
        if (!item.id && !item.metadata) { await list(key); continue; }
        const size=Number(item.metadata?.size ?? item.metadata?.contentLength);
        if (!Number.isSafeInteger(size) || size < 0) refuse('Storage object size missing');
        objects.push({key,size,etag:item.metadata?.eTag ?? item.metadata?.etag ?? '',last_modified:item.updated_at ?? null});
      }
      if (page.length < 1000) break;
    }
  }
  await list(); const manifest=inventory(objects,'supabase-storage','trip-covers');
  await writeJson(join(args.target,'storage-inventory.json'),manifest);
  if (args.download) {
    await downloadObjects(manifest,{...args,target:join(args.target,'storage-objects')},async object => {
      const path=object.key.split('/').map(encodeURIComponent).join('/');
      const response=await fetch(`${base}/storage/v1/object/authenticated/trip-covers/${path}`,{headers,redirect:'error',signal:AbortSignal.timeout(120000)});
      if (!response.ok || !response.body) refuse('Storage download failed');
      return Readable.fromWeb(response.body);
    });
  }
  console.log(JSON.stringify({count:manifest.count,bytes:manifest.bytes,downloaded:args.download}));
}
entry(import.meta,main);
