import { GetObjectCommand } from '@aws-sdk/client-s3';
import { cli, credentials, dryRun, entry, readJson, required } from './common.mjs';
import { downloadObjects, validateInventory } from './objects.mjs';
import { r2Client } from './r2-client.mjs';
export async function main() {
  const args=cli({manifest:{type:'string'},concurrency:{type:'string',default:'2'}});
  if (dryRun(args,'R2 manifest download with resume, capacity checks and verification; live use requires --manifest --max-bytes --env-file')) return;
  required(args,['manifest']); const env=await credentials(args['env-file']); const client=r2Client(env);
  try {
    const manifest=validateInventory(await readJson(args.manifest),'r2',env.R2_BUCKET);
    await downloadObjects(manifest,args,async object => {
      const response = await client.send(new GetObjectCommand({Bucket:env.R2_BUCKET,Key:object.key,IfMatch:object.etag || undefined}));
      return response.Body;
    });
  } finally { client.destroy(); }
}
entry(import.meta,main);
