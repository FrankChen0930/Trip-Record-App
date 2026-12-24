import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cli, configure, dryRun, entry, required, writeJson, refuse, assertPrivate, guardedBudget, numberOption } from './common.mjs';
import { downloadObjects, inventory, validateInventory } from './objects.mjs';
import { connectR2 } from './r2-credentials.mjs';

export async function readR2Manifest(path, bucket) {
  let text;
  text = await readFile(path,'utf8');
  try {
    if (text.trimStart().startsWith('{') && !text.trimStart().startsWith('{"key"')) {
      const parsed = JSON.parse(text);
      if (parsed.objects) return validateInventory(parsed,'r2',bucket??parsed.bucket);
    }
  } catch { /* JSONL is parsed below. */ }
  try { return inventory(text.split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line)),'r2',bucket); }
  catch { refuse('Invalid inventory (details suppressed)'); }
}
export async function listR2(client, bucket) {
  const objects=[]; let token;
  do {
    const page=await client.send(new ListObjectsV2Command({Bucket:bucket,ContinuationToken:token,MaxKeys:1000}));
    for (const o of page.Contents??[]) objects.push({key:o.Key,size:o.Size,etag:o.ETag??'',lastModified:o.LastModified?.toISOString()??null});
    if (page.IsTruncated && (!page.NextContinuationToken || page.NextContinuationToken===token)) refuse('Inventory pagination did not progress');
    token=page.IsTruncated?page.NextContinuationToken:undefined;
  } while(token);
  return inventory(objects,'r2',bucket);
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
      const old=validateInventory(JSON.parse(await readFile(path,'utf8')),'r2',bucket);
      if (JSON.stringify(old)!==JSON.stringify(manifest)) refuse('Inventory changed; use a fresh backup set');
    }
    await downloadR2(client,bucket,manifest,args);
  } finally { client.destroy(); }
}
entry(import.meta,main);
