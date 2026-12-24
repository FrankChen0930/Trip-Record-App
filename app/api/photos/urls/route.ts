import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2Client, R2_BUCKET } from '@/lib/r2';
import { photoUrlsResponse } from '@/lib/photoUrls';

export async function POST(req: Request) {
  return photoUrlsResponse(req, {
    sign: (key, ttl) => getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }), { expiresIn: ttl }),
  });
}
