import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { cli, credentials, dryRun, entry, writeJson, refuse } from './common.mjs';
import { inventory } from './objects.mjs';
import { r2Client } from './r2-client.mjs';
import { join } from 'node:path';
export async function main() {
  const args = cli(); if (dryRun(args,'R2 read-only ListObjectsV2 -> r2-inventory.json (requires dedicated --env-file for live use)')) return;
  const env = await credentials(args['env-file']); const client = r2Client(env);
  const objects=[]; let token;
  try {
    do {
      const page = await client.send(new ListObjectsV2Command({Bucket:env.R2_BUCKET,ContinuationToken:token}));
      for (const item of page.Contents ?? []) objects.push({key:item.Key,size:item.Size,etag:item.ETag ?? '',last_modified:item.LastModified?.toISOString() ?? null});
      if (page.IsTruncated && (!page.NextContinuationToken || page.NextContinuationToken === token)) refuse('Inventory pagination did not progress');
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    const manifest=inventory(objects,'r2',env.R2_BUCKET);
    await writeJson(join(args.target,'r2-inventory.json'),manifest);
    console.log(JSON.stringify({count:manifest.count,bytes:manifest.bytes,by_kind:manifest.by_kind,multipart_count:manifest.multipart_count}));
  } finally { client.destroy(); }
}
entry(import.meta,main);
