import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { readFile, lstat, realpath, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve, dirname, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { r2Bucket, refuse, writeJson, readJson, assertPrivate, guardedReserve, errorResult, requireTool } from './common.mjs';
import { parseCopy, checkDumpChecksum } from './dump-inspect.mjs';
import { inventory, validateInventory } from './objects.mjs';
import { thumbKeyFor, isVideoPath, isSafePhotoKey } from '../../features/photos/lib/keys.ts';

const stored = row => ['t',true,'true'].includes(row.is_storage);
const image = key => /\.(webp|jpe?g|png|gif)$/i.test(key);
const thumbnail = key => /_thumb\.webp$/i.test(key);
export function snapshotTime(value) {
  if (typeof value!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value))) refuse('Explicit ISO snapshot time required');
  return value;
}
function originClass(url, origin) {
  if (/\/storage\/v1\/object\//.test(url.pathname)) return 'supabase_storage';
  if (origin && url.origin===new URL(origin).origin) return 'configured';
  if (/(^|\.)r2\.dev$/i.test(url.hostname)) return 'r2_dev_like';
  return 'other_external';
}
// Inspect the raw path BEFORE WHATWG URL normalizes dot segments/backslashes.
function urlReference(value, origin) {
  if (typeof value!=='string' || !value) return {key:null};
  const raw=/^https:\/\/([^/?#]+)(\/[^?#]*)?(.*)$/i.exec(value);
  if (!raw) return {key:null,unsafe:true};
  try {
    const url=new URL(value);
    const origin_class=originClass(url,origin);
    const path=decodeURIComponent((raw[2]??'/').slice(1));
    const storage=/^storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/.exec(path);
    const key=storage?storage[2]:path;
    if (raw[3] || url.username || url.password || raw[1].includes('\\') || !isSafePhotoKey(key)) return {key:null,unsafe:true,origin_class};
    if (storage) return {key,provider:'supabase-storage',bucket:storage[1],origin_class};
    if (origin && url.origin!==new URL(origin).origin) return {key:null,origin_class};
    return {key,provider:'r2',origin_class};
  } catch {return {key:null,unsafe:true};}
}
function photoReference(row, origin) {
  const url=urlReference(row.url,origin);
  // is_storage historically also denotes R2. A Storage URL supplies the provider/bucket.
  if (stored(row) && url.provider==='supabase-storage') {
    if (row.storage_path && !isSafePhotoKey(row.storage_path)) return {...url,key:null,unsafe:true};
    return url;
  }
  if (stored(row) && row.storage_path) return isSafePhotoKey(row.storage_path)?
    {key:row.storage_path,provider:'r2',origin_class:url.origin_class,unsafe:url.unsafe}:
    {key:null,unsafe:true,origin_class:url.origin_class};
  return url;
}
export function photoKey(row, origin) { const ref=photoReference(row,origin); return ref.provider==='r2'?ref.key:null; }
export function coverKey(row, origin) {
  const ref=urlReference(row.cover_url);
  if (origin) {try {if(new URL(row.cover_url).origin!==new URL(origin).origin) return null;} catch {return null;}}
  return ref.provider==='supabase-storage' && ref.bucket==='trip-covers' && /^covers\/[^/]+$/.test(ref.key)?ref.key:null;
}

/** Public return value contains aggregates only; details are passed to a private sink. */
export function reconcile(rows, objects, {kind='r2',origin,storageManifest,details=[]}={}) {
  const keys=new Set(objects.map(o=>o.key)), refs=new Map(), thumbs=new Set();
  const result={rows:rows.length,rows_with_object:0,rows_missing_object:0,unsafe_references:0,
    trip_prefix_mismatch:0,trip_prefix_checked:0,trip_prefix_not_applicable:0,trip_prefix_unverified:0,
    shared_references:0,duplicate_references:0,missing_originals:0,missing_thumbnails:0,orphan_objects:0,orphan_thumbnails:0,
    video_references:0,video_objects:objects.filter(o=>isVideoPath(o.key)).length,missing_videos:0,orphan_videos:0,
    is_storage_rows:0,unmapped_storage_rows:0,supabase_storage_rows:0,storage_rows_with_object:0,storage_missing_originals:0,
    storage_unchecked_rows:0,storage_bucket_mismatch:0,storage_path_mismatch:0,non_r2_external_urls:0,
    legacy_origins:{r2_dev_like:0,configured:0,supabase_storage:0,other_external:0}};
  const storageKeys=new Set(storageManifest?.objects.map(o=>o.key)??[]);
  for (const [index,row] of rows.entries()) {
    if(stored(row)) result.is_storage_rows++;
    const ref=kind==='storage'?{key:coverKey(row,origin),provider:'r2'}:photoReference(row,origin);
    if (ref.origin_class) result.legacy_origins[ref.origin_class]++;
    const key=ref.key;
    const issues=[];
    if(ref.unsafe) {result.unsafe_references++;issues.push('unsafe_reference');}
    if (!key) {
      if(stored(row)) {result.unmapped_storage_rows++;result.rows_missing_object++;}
      if(row.url || row.cover_url) result.non_r2_external_urls++;
      if(issues.length) details.push({row_id:row.id??null,row_index:index,key:row.storage_path??null,issues});
      continue;
    }
    if(/^trips\/[^/]+\//.test(key)) {
      if(!row.trip_id) result.trip_prefix_unverified++;
      else {result.trip_prefix_checked++;if(!key.startsWith(`trips/${row.trip_id}/`)) {result.trip_prefix_mismatch++;issues.push('trip_prefix_mismatch');}}
    } else result.trip_prefix_not_applicable++;
    const identity=JSON.stringify([ref.provider,ref.bucket??'',key]);
    const list=refs.get(identity)??[];
    list.push({trip:row.trip_id??null,id:row.id??null,index,key});refs.set(identity,list);
    if (ref.provider==='supabase-storage') {
      if(stored(row)) result.supabase_storage_rows++;
      if(row.storage_path && row.storage_path!==key) {result.storage_path_mismatch++;issues.push('storage_path_mismatch');}
      if(!storageManifest) result.storage_unchecked_rows++;
      else if(storageManifest.bucket!==ref.bucket) {result.storage_bucket_mismatch++;result.storage_unchecked_rows++;}
      else if(storageKeys.has(key)) result.storage_rows_with_object++;
      else {result.storage_missing_originals++;issues.push('storage_missing_original');}
    } else {
      if(keys.has(key)) result.rows_with_object++;
      else {result.rows_missing_object++;issues.push('missing_original');}
      if(isVideoPath(key)) {result.video_references++;if(!keys.has(key)) result.missing_videos++;}
      if(kind==='r2' && image(key) && !thumbnail(key)) thumbs.add(thumbKeyFor(key));
    }
    details.push({row_id:row.id??null,row_index:index,key,provider:ref.provider,issues});
  }
  const r2Refs=new Set();
  for(const [identity,list] of refs) {
    const [provider,,key]=JSON.parse(identity);
    if(provider==='r2') r2Refs.add(key);
    if(list.length>1) {
      result.shared_references++;
      details.push({key,issues:['shared_reference'],rows:list.map(r=>({row_id:r.id,row_index:r.index}))});
    }
    const trips=new Map();
    for(const row of list) if(row.trip!==null) trips.set(row.trip,(trips.get(row.trip)??0)+1);
    result.duplicate_references += [...trips.values()].reduce((n,count)=>n+Math.max(0,count-1),0);
    // Old callable API without trip_id cannot establish within-trip duplication.
  }
  for(const key of r2Refs) if(!keys.has(key)) result.missing_originals++;
  for(const key of thumbs) if(!keys.has(key)) {result.missing_thumbnails++;details.push({key,issues:['missing_thumbnail']});}
  for(const key of keys) {
    if(kind==='r2' && thumbnail(key)) {
      if(!thumbs.has(key) && !r2Refs.has(key)) {result.orphan_thumbnails++;details.push({key,issues:['orphan_thumbnail']});}
    } else if(!r2Refs.has(key)) {
      result.orphan_objects++;if(isVideoPath(key)) result.orphan_videos++;
      details.push({key,issues:['orphan_object']});
    }
  }
  result.trip_prefix_status=result.trip_prefix_checked?'checked':result.trip_prefix_unverified?'unverified':'not_applicable';
  // Legacy field names remain available to callers of the previous tool.
  result.thumbnails_missing=result.missing_thumbnails;result.thumbnails_orphaned=result.orphan_thumbnails;
  if(kind==='storage') {result.external_cover_urls=result.non_r2_external_urls;delete result.non_r2_external_urls;}
  return result;
}

export async function readInventory(input,{provider='r2',bucket,snapshot}={}) {
  if(!input) refuse('Inventory input required','CONFIG_INVALID','MANIFEST_MISSING');
  let s;
  try {s=await lstat(input);} catch(e) {if(e.code==='ENOENT') refuse('Inventory input missing','CONFIG_INVALID','MANIFEST_MISSING');throw e;}
  let manifest,time,timeSource,bucketVerification='manifest';
  if(s.isDirectory()) {
    await assertPrivate(input,{directory:true});
    const summary=await readJson(join(input,'summary.json'));
    await assertPrivate(join(input,'manifest.jsonl'));
    const objects=(await readFile(join(input,'manifest.jsonl'),'utf8')).split('\n').filter(l=>l.trim()).map(l=>JSON.parse(l));
    if(summary.readOnly!==true || provider!=='r2' || (summary.provider && summary.provider!==provider)) refuse('Inventory provider mismatch');
    if(!summary.bucket) {if(!bucket) refuse('Historical JSONL requires explicit --bucket attestation');bucketVerification='owner_attested';}
    const selectedBucket=summary.bucket??bucket;
    if(bucket && selectedBucket!==bucket) refuse('Inventory bucket mismatch');
    for(const object of objects) if((object.bucket && object.bucket!==selectedBucket)||(object.provider && object.provider!==provider)) refuse('Mixed inventory provider/buckets');
    manifest=inventory(objects,provider,selectedBucket);
    if(summary.summary?.objects!==manifest.count || summary.summary?.bytes!==manifest.bytes) refuse('Incomplete inventory totals');
    time=summary.snapshotTime??summary.generatedAt;timeSource=summary.snapshotTime?'manifest':'inventory_completion';
  } else {
    await assertPrivate(dirname(resolve(input)),{directory:true});
    const m=await readJson(input);
    if(typeof m.bucket!=='string' || !m.bucket || (bucket && m.bucket!==bucket)) refuse('Inventory bucket mismatch');
    for(const object of m.objects??[]) if((object.bucket && object.bucket!==m.bucket)||(object.provider && object.provider!==provider)) refuse('Mixed inventory provider/buckets');
    manifest=validateInventory(m,provider,m.bucket);
    time=m.snapshotTime??m.generatedAt;timeSource=m.timeSource??'manifest';
    if(!['manifest','inventory_completion','owner_attested'].includes(timeSource)) refuse('Invalid inventory time provenance');
  }
  if(typeof manifest.bucket!=='string' || !manifest.bucket || /[\p{Cc}]/u.test(manifest.bucket)) refuse('Inventory bucket required');
  if(snapshot) {
    snapshotTime(snapshot);
    if(time && Date.parse(time)!==Date.parse(snapshot)) refuse('Inventory snapshot override conflicts with manifest');
    if(!time) {time=snapshot;timeSource='owner_attested';}
  }
  snapshotTime(time);
  return {...manifest,snapshotTime:time,timeSource,bucketVerification};
}
export function validateReportName(name) {
  if(typeof name!=='string' || name.length>64 || !/^reconcile-[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(name))
    refuse('Private report basename required','CONFIG_INVALID','INVALID_REPORT_NAME');
  return name;
}
export async function reportTarget(root,target,name) {
  validateReportName(name);
  if(!target) refuse('Report target required','CONFIG_INVALID','TARGET_PERMISSION');
  const base=await realpath(root),dest=resolve(target);
  const rel=relative(base,dest);
  if(!rel || rel==='..' || rel.startsWith('../') || isAbsolute(rel)) refuse('Report must be inside private BACKUP_ROOT subdirectory','CONFIG_INVALID','TARGET_PERMISSION');
  let current=base;
  await assertPrivate(base,{directory:true});
  for(const part of rel.split('/')) {current=join(current,part);await assertPrivate(current,{directory:true});}
  await access(dest,constants.W_OK);
  try {await lstat(join(dest,name));refuse('Report already exists','CONFIG_INVALID','REPORT_EXISTS');} catch(e) {if(e.code!=='ENOENT') throw e;}
  return join(dest,name);
}
export async function writeDetailedReport(root,target,name,details) {
  await writeJson(await reportTarget(root,target,name),details);
}
export function options(argv) {
  return parseArgs({args:argv??process.argv.slice(2),strict:true,allowPositionals:false,options:{
    target:{type:'string'},'dry-run':{type:'boolean',default:false},manifest:{type:'string'},'storage-manifest':{type:'string'},'storage-bucket':{type:'string'},
    'storage-snapshot-time':{type:'string'},kind:{type:'string',default:'r2'},report:{type:'string'},
    'backup-root':{type:'string'},'dump-dir':{type:'string'},bucket:{type:'string'},'legacy-origin':{type:'string'},
    'db-snapshot-time':{type:'string'},'inventory-snapshot-time':{type:'string'}}}).values;
}
export function validateOptions(args) {
  if(!['r2','storage'].includes(args.kind)) refuse('Unknown reconcile kind','CONFIG_INVALID','INVALID_ARGUMENT');
  snapshotTime(args['db-snapshot-time']);
  if(args['legacy-origin']) {try {const u=new URL(args['legacy-origin']);if(u.protocol!=='https:' || u.pathname!=='/' || u.search || u.hash || u.username || u.password) refuse('Invalid legacy origin');} catch {refuse('Invalid legacy origin');}}
  const root=args['backup-root'];
  if(root && !isAbsolute(root)) refuse('Explicit BACKUP_ROOT or --backup-root required');
  if(!args.manifest || !args['dump-dir']) refuse('Manifest and dump directory required','CONFIG_INVALID','INVALID_ARGUMENT');
  if(args.report!==undefined) {validateReportName(args.report);if(!args.target) refuse('Report target required','CONFIG_INVALID','INVALID_ARGUMENT');}
  for(const key of ['inventory-snapshot-time','storage-snapshot-time']) if(args[key]) snapshotTime(args[key]);
  if(args.bucket!==undefined) validateBucket(args.bucket,args.kind);
  if(args['storage-bucket']!==undefined) validateBucket(args['storage-bucket'],'storage');
  if(args.kind==='storage' && args.bucket && args.bucket!=='trip-covers') refuse('Cover inventory bucket mismatch');
  return root;
}
export function validateBucket(value,kind='r2') {
  if(kind==='r2') return r2Bucket(value);
  // Storage bucket identifiers: no path or control syntax.
  if(typeof value!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(value)) refuse('Invalid inventory bucket');
  return value;
}
export async function preflight(args,{checkDisk=guardedReserve,checkTool=requireTool}={}) {
  const root=validateOptions(args)??process.env.BACKUP_ROOT;
  if(!root || !isAbsolute(root)) refuse('Explicit BACKUP_ROOT or --backup-root required');
  await assertPrivate(root,{directory:true});
  if(await realpath(root)!==resolve(root)) refuse('Backup root symlink refused');
  const m=await readInventory(args.manifest,{provider:args.kind==='r2'?'r2':'supabase-storage',bucket:args.bucket,snapshot:args['inventory-snapshot-time']});
  if(args.kind==='storage' && m.bucket!=='trip-covers') refuse('Cover inventory bucket mismatch');
  const storageManifest=args['storage-manifest']?await readInventory(args['storage-manifest'],{provider:'supabase-storage',bucket:args['storage-bucket'],snapshot:args['storage-snapshot-time']}):undefined;
  if(args.report) await reportTarget(root,args.target,args.report);
  if(!args['dump-dir']) refuse('--dump-dir required');
  await checkDumpChecksum(args['dump-dir']);
  checkTool('pg_restore');checkTool('gpg');
  // Reports can contain every row/object; reserve a conservative metadata budget.
  const bytes=(await lstat(join(args['dump-dir'],'public.dump.gpg'))).size;
  await checkDisk({target:root},args.report?bytes*8+m.count*4096+1024**2:0);
  return {root,m,storageManifest};
}
export async function main() {
  const args=options(),{root,m,storageManifest}=await preflight(args);
  const timing={db_snapshot_time:args['db-snapshot-time'],inventory_snapshot_time:m.snapshotTime,
    inventory_time_source:m.timeSource,bucket_verification:m.bucketVerification,
    skew_seconds:Math.abs(Date.parse(args['db-snapshot-time'])-Date.parse(m.snapshotTime))/1000,
    skew_note:'快照時間差內的新增或刪除可能造成少量無引用／遺失；計數不代表 PASS／FAIL。'};
  if(storageManifest) {timing.storage_inventory_snapshot_time=storageManifest.snapshotTime;timing.storage_skew_seconds=Math.abs(Date.parse(args['db-snapshot-time'])-Date.parse(storageManifest.snapshotTime))/1000;}
  if(args['dry-run']) {console.log(JSON.stringify({state:'dry_run_validated',...timing}));return;}
  const table=args.kind==='r2'?'trip_photos':'trips',rows=[],details=[];
  const columns=args.kind==='r2'?['id','trip_id','url','storage_path','is_storage']:['id','cover_url'];
  await parseCopy(createInterface({input:process.stdin,crlfDelay:Infinity}),(t,row)=> {
    if(t===table) rows.push(Object.fromEntries(columns.map(k=>[k,row[k]])));
  },{requireTables:[table],requireColumns:{[table]:columns}});
  const result={...reconcile(rows,m.objects,{kind:args.kind,origin:args['legacy-origin'],storageManifest,details}),...timing,
    schema_verification:'COPY columns validated locally; production column catalog remains unverified',private_report_written:!!args.report};
  if(args.report) await writeDetailedReport(root,args.target,args.report,{summary:result,details});
  console.log(JSON.stringify(result));
}
// Unlike generic backup entrypoints, ALL console output here is aggregate JSON.
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(error=> {
  const result=errorResult(error);console.error(JSON.stringify({state:'error',exit_code:result.exitCode,code:result.code,hint:result.hint}));process.exitCode=result.exitCode;
});
