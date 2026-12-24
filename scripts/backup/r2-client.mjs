import { S3Client } from '@aws-sdk/client-s3';
import { required, refuse } from './common.mjs';
export function r2Client(env) {
  required(env,['R2_ACCOUNT_ID','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','R2_BUCKET']);
  if (!/^[a-f0-9]{32}$/i.test(env.R2_ACCOUNT_ID) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.R2_BUCKET)) refuse('R2_ACCOUNT_ID or R2_BUCKET invalid');
  return new S3Client({ region:'auto',endpoint:`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,credentials:{accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY}, maxAttempts:3 });
}
