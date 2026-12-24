import { createInterface } from 'node:readline';
import { cli, configure, readJson, entry, refuse, writeJson, required } from './common.mjs';
import { parseCopy } from './dump-inspect.mjs';
import { validateInventory } from './objects.mjs';
import { thumbKeyFor, isVideoPath, isPhotoObjectKey } from '../../features/photos/lib/keys.ts';
export function photoKey(row, origin) {
  if (['t',true,'true'].includes(row.is_storage) && row.storage_path) return isPhotoObjectKey(row.storage_path)?row.storage_path:null;
  if (origin && row.url) {
    try {
      const url=new URL(row.url),base=new URL(origin);
      if (url.origin===base.origin && !url.search && !url.hash) {
        const key=decodeURIComponent(url.pathname.slice(1));
        if (isPhotoObjectKey(key)) return key;
      }
    } catch { /* external/unrecognized */ }
  }
  return null;
}
export function coverKey(row, origin) {
  try {
    const url=new URL(row.cover_url),base=new URL(origin);
    const prefix='/storage/v1/object/public/trip-covers/';
    if (url.origin!==base.origin || !url.pathname.startsWith(prefix) || url.search || url.hash) return null;
    const key=decodeURIComponent(url.pathname.slice(prefix.length));
    if (!/^covers\/[^/]+$/.test(key) || key.includes('..') || key.includes('\\')) return null;
    return key;
  } catch {return null;}
}
export function reconcile(rows, objects, {kind='r2',origin}={}) {
  const keys=new Set(objects.map(o=>o.key)), refs=new Map(),thumbs=new Set();
  const result={rows:rows.length,rows_with_object:0,rows_missing_object:0,orphan_objects:0,duplicate_references:0,thumbnails_missing:0,thumbnails_orphaned:0,non_r2_external_urls:0,is_storage_rows:0,unmapped_storage_rows:0};
  for (const row of rows) {
    if (['t',true,'true'].includes(row.is_storage)) result.is_storage_rows++;
    const key=kind==='r2'?photoKey(row,origin):coverKey(row,origin);
    if (!key) {
      if (kind==='r2' && ['t',true,'true'].includes(row.is_storage)) {result.unmapped_storage_rows++; result.rows_missing_object++;}
      if (row.url || row.cover_url) result.non_r2_external_urls++;
      continue;
    }
    if (keys.has(key)) result.rows_with_object++; else result.rows_missing_object++;
    refs.set(key,(refs.get(key)??0)+1);
    if (kind==='r2' && !isVideoPath(key)) thumbs.add(thumbKeyFor(key));
  }
  result.duplicate_references=[...refs.values()].reduce((n,c)=>n+Math.max(0,c-1),0);
  for (const t of thumbs) if (!keys.has(t)) result.thumbnails_missing++;
  for (const key of keys) {
    if (kind==='r2' && /_thumb\.webp$/i.test(key)) {if (!thumbs.has(key)) result.thumbnails_orphaned++;}
    else if (!refs.has(key)) result.orphan_objects++;
  }
  if (kind!=='r2') {result.external_cover_urls=result.non_r2_external_urls; delete result.non_r2_external_urls;}
  return result;
}
export async function main() {
  const args=cli({manifest:{type:'string'},kind:{type:'string',default:'r2'},report:{type:'string'}});
  const env=await configure(args);
  if (!['r2','storage'].includes(args.kind)) refuse('Unknown reconcile kind');
  if (args.kind==='r2') required(env,['R2_BUCKET']); else required(env,['BACKUP_SUPABASE_URL']);
  const m=await readJson(args.manifest); validateInventory(m,args.kind==='r2'?'r2':'supabase-storage',args.kind==='r2'?env.R2_BUCKET:'trip-covers');
  if ((args.kind==='r2' && m.provider!=='r2') || (args.kind==='storage' && m.provider!=='supabase-storage')) refuse('Reconcile provider mismatch');
  const table=args.kind==='r2'?'trip_photos':'trips',rows=[];
  await parseCopy(createInterface({input:process.stdin,crlfDelay:Infinity}),(t,row)=> {
    if (t===table) rows.push(args.kind==='r2'?Object.fromEntries(['id','url','storage_path','is_storage','created_at'].map(k=>[k,row[k]])):{cover_url:row.cover_url});
  },{requireTables:[table],requireColumns:{[table]:args.kind==='r2'?['id','url','storage_path','is_storage','created_at']:['cover_url']}});
  const result=reconcile(rows,m.objects,{kind:args.kind,origin:args.kind==='r2'?env.R2_PUBLIC_URL:env.BACKUP_SUPABASE_URL});
  if (args.report) {
    if (!/^reconcile-[a-z]+\.json$/.test(args.report)) refuse('Report basename required');
    await writeJson(args.target+'/'+args.report,result);
  }
  console.log(JSON.stringify(result));
}
entry(import.meta,main);
