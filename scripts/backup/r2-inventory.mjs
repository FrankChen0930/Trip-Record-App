import { backupOptions } from './cli-options.mjs';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { configure, dryRun, entry, writeJson, refuse, guardedReserve } from './common.mjs';
import { inventory, summary } from './objects.mjs';
import { connectR2 } from './r2-client.mjs';
import { join } from 'node:path';
export async function main() {
  const args = backupOptions('r2-inventory'); if (dryRun(args,'R2 read-only ListObjectsV2 -> r2-inventory.json (requires encrypted --credentials and non-secret --config)')) return;
  await configure(args,{dataTarget:true});
  await guardedReserve(args,0);
  const {client,bucket} = await connectR2(args.credentials);
  const snapshotTime=new Date().toISOString();
  const objects=[]; let token;
  try {
    do {
      const page = await client.send(new ListObjectsV2Command({Bucket:bucket,ContinuationToken:token}));
      for (const item of page.Contents ?? []) objects.push({key:item.Key,size:item.Size,etag:item.ETag ?? '',last_modified:item.LastModified?.toISOString() ?? null});
      if (page.IsTruncated && (!page.NextContinuationToken || page.NextContinuationToken === token)) refuse('Inventory pagination did not progress');
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    const manifest=inventory(objects,'r2',bucket);
    await writeJson(join(args.target,'r2-inventory.json'),{...manifest,snapshotTime});
    console.log(JSON.stringify(summary(manifest)));
  } finally { client.destroy(); }
}
entry(import.meta,main);
