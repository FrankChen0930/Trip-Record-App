import { authorizeMediaWrite } from '@/lib/server/mediaWrite';
import { thumbKeyFor } from '@/features/photos/lib/keys';
import { requireMember, requireTrip, authErrorResponse } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2Client, R2_BUCKET, isLocalPhotoStack } from '@/lib/r2';

// 簽發 R2 直傳用的 presigned PUT URL。
// Session verification plus explicit group check and user-scoped RLS.
const ALLOWED_EXT: Record<string, string> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

export async function POST(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    const auth = await requireMember(req);
    const { tripId, day, ext, withThumb, size, thumbSize, type } = await req.json();
    if (typeof tripId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tripId)) {
      return NextResponse.json({ error: 'tripId 格式錯誤' }, { status: 400 });
    }
    const dayNum = Number(day);
    if (!Number.isInteger(dayNum) || dayNum < 0 || dayNum > 99) {
      return NextResponse.json({ error: 'day 格式錯誤' }, { status: 400 });
    }
    const extension = String(ext).toLowerCase();
    const contentType = Object.hasOwn(ALLOWED_EXT, extension) ? ALLOWED_EXT[extension] : undefined;
    if (!contentType) {
      return NextResponse.json({ error: `不支援的檔案類型：${ext}` }, { status: 400 });
    }

    if (!Number.isSafeInteger(size) || size <= 0 || size > 100 * 1024 * 1024 || type !== contentType ||
        (withThumb === true && (!Number.isSafeInteger(thumbSize) || thumbSize <= 0 || thumbSize > 5 * 1024 * 1024))) {
      return NextResponse.json({ error: 'INVALID_MEDIA_SIZE_OR_TYPE' }, { status: 400 });
    }
    await requireTrip(auth, tripId);
    await authorizeMediaWrite(auth, tripId);

    const local=isLocalPhotoStack();
    // Local Storage refuses objects over its 50 MiB file_size_limit; say so before uploading.
    if(local&&size>50*1024*1024)return NextResponse.json({error:'LOCAL_MEDIA_TOO_LARGE'},{status:413});
    const key = `trips/${tripId}/day${dayNum}/${local?auth.memberId+'_':''}${crypto.randomUUID()}.${String(ext).toLowerCase()}`;
    if(local){const {error}=await auth.client.rpc('app_local_reserve_photo',{p_trip:tripId,p_day:dayNum,p_key:key});if(error)return NextResponse.json({error:'LOCAL_PHOTO_FORBIDDEN'},{status:403});}
    const uploadUrl = await getSignedUrl(
      getR2Client(),
      new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType, ContentLength: size }),
      { expiresIn: 600 }
    );

    if (withThumb === true && contentType.startsWith('image/')) {
      const thumbKey = thumbKeyFor(key);
      const thumbUploadUrl = await getSignedUrl(
        getR2Client(),
        new PutObjectCommand({ Bucket: R2_BUCKET, Key: thumbKey, ContentType: 'image/webp', ContentLength: thumbSize }),
        { expiresIn: 600 }
      );
      return NextResponse.json({ key, uploadUrl, contentType, thumbKey, thumbUploadUrl });
    }
    return NextResponse.json({ key, uploadUrl, contentType });
  } catch (e) {
    return authErrorResponse(e);
  }
}
