import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { cli, configure, dryRun, entry, required, writeJson, refuse, assertPrivate, guardedBudget, numberOption } from './common.mjs';
import { downloadObjects, inventory, validateInventory } from './objects.mjs';
import { connectR2 } from './r2-credentials.mjs';

export async function readR2Manifest(path, bucket) {
  const text=await readFile(path,'utf8');
  let parsed;
  try { parsed=JSON.parse(text); } catch { /* Multi-row JSONL below. */ }
  if(parsed?.objects) {
    for(const object of parsed.objects) if((object.bucket && object.bucket!==parsed.bucket)||(object.provider && object.provider!=='r2')) refuse('Mixed inventory provider/buckets');
    const result=validateInventory(parsed,'r2',bucket??parsed.bucket);
    if(parsed.snapshotTime) return {...result,snapshotTime:parsed.snapshotTime,timeSource:parsed.timeSource??'manifest'};
    return result;
  }
  let objects;
  try { objects=text.split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line)); }
  catch { refuse('Invalid inventory (details suppressed)'); }
  let summary;
  try { summary=await readFile(join(dirname(path),'summary.json'),'utf8'); }
  catch(e) { if(e.code!=='ENOENT') throw e; }
  if(summary) {
    await assertPrivate(join(dirname(path),'summary.json'));
    summary=JSON.parse(summary);
    if(summary.readOnly!==true || (summary.provider && summary.provider!=='r2') || (bucket && summary.bucket && summary.bucket!==bucket)) refuse('Inventory provider/bucket mismatch');
    bucket??=summary.bucket;
  }
  for(const object of objects) if((object.bucket && object.bucket!==bucket)||(object.provider && object.provider!=='r2')) refuse('Mixed inventory provider/buckets');
  const result=inventory(objects,'r2',bucket);
  if(summary) {
    if(summary.summary?.objects!==result.count || summary.summary?.bytes!==result.bytes) refuse('Incomplete inventory totals');
    const time=summary.snapshotTime??summary.generatedAt;
    if(time) {
      if(!Number.isFinite(Date.parse(time))) refuse('Invalid inventory snapshot time');
      return {...result,snapshotTime:time,timeSource:summary.snapshotTime?'manifest':'inventory_completion'};
    }
  }
  return result;
}
export async function listR2(client, bucket) {
  const snapshotTime=new Date().toISOString();
  const objects=[]; let token;
  do {
    const page=await client.send(new ListObjectsV2Command({Bucket:bucket,ContinuationToken:token,MaxKeys:1000}));
    for (const o of page.Contents??[]) objects.push({key:o.Key,size:o.Size,etag:o.ETag??'',lastModified:o.LastModified?.toISOString()??null});
    if (page.IsTruncated && (!page.NextContinuationToken || page.NextContinuationToken===token)) refuse('Inventory pagination did not progress');
    token=page.IsTruncated?page.NextContinuationToken:undefined;
  } while(token);
  return {...inventory(objects,'r2',bucket),snapshotTime,timeSource:'manifest'};
}
export async function downloadR2(client,bucket,manifest,args,checkDisk) {
  return downloadObjects(manifest,args,async object=> {
    try {
      const response=await client.send(new GetObjectCommand({Bucket:bucket,Key:object.key,IfMatch:object.etag?`"${object.etag.replaceAll('"','')}"`:undefined}));
      return response.Body;
    } catch(e) {
      if (e.$metadata?.httpStatusCode===412) refuse('Remote object changed; use a fresh inventory and backup set');
      if ([401,403,404].includes(e.$metadata?.httpStatusCode)) refuse('R2 object unavailable or access denied; stop and review');
      throw e;
    }
  },checkDisk);
}
export async function main() {
  const args=cli({manifest:{type:'string'},credentials:{type:'string'},relist:{type:'boolean'},concurrency:{type:'string',default:'4'}});
  if (dryRun(args,'R2 encrypted credentials, JSONL inventory, bounded resumable download')) return;
  if (!args.relist) required(args,['manifest']);
  await configure(args,{dataTarget:true});
  numberOption(args.concurrency,'concurrency',{integer:true,min:1});
  if(Number(args.concurrency)>8) refuse('Concurrency must be 1..8');
  if(!args.relist) {
    await assertPrivate(args.manifest,{missing:'MANIFEST_MISSING'});
    // Parse before prompting, even though bucket matching requires decrypted credentials.
    await readR2Manifest(args.manifest);
  }
  await guardedBudget(args,numberOption(args['max-bytes'],'--max-bytes',{integer:true,min:1}));
  const {client,bucket}=await connectR2(args.credentials);
  try {
    const manifest=args.relist?await listR2(client,bucket):await readR2Manifest(args.manifest,bucket);
    // The normalized manifest is also consumed by archive and offline reconciliation.
    const path=join(args.target,'..','r2-inventory.json');
    try { await writeJson(path,manifest); }
    catch (e) {
      if (e.code!=='EEXIST') throw e;
      const old=await readR2Manifest(path,bucket);
      if (JSON.stringify(old)!==JSON.stringify(manifest)) refuse('Inventory changed; use a fresh backup set');
    }
    await downloadR2(client,bucket,manifest,args);
  } finally { client.destroy(); }
}
entry(import.meta,main);
