import { thumbKeyFor } from '@/features/photos/lib/keys';
import { createServerSupabase } from '@/lib/supabase/server';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2Client, R2_BUCKET } from '@/lib/r2';

// 簽發 R2 直傳用的 presigned PUT URL。
// TODO(P2b): RLS 啟用後，這裡要驗 Supabase session 才簽發。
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
    const { tripId, day, ext, withThumb } = await req.json();
    if (typeof tripId !== 'string' || !/^[\w-]{1,64}$/.test(tripId)) {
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

    const { data: trip, error } = await createServerSupabase().from('trips').select('id').eq('id', tripId).maybeSingle();
    if (error) throw error;
    if (!trip) return NextResponse.json({ error: '找不到旅程' }, { status: 404 });

    const key = `trips/${tripId}/day${dayNum}/${crypto.randomUUID()}.${String(ext).toLowerCase()}`;
    const uploadUrl = await getSignedUrl(
      getR2Client(),
      new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType }),
      { expiresIn: 600 }
    );

    if (withThumb === true && contentType.startsWith('image/')) {
      const thumbKey = thumbKeyFor(key);
      const thumbUploadUrl = await getSignedUrl(
        getR2Client(),
        new PutObjectCommand({ Bucket: R2_BUCKET, Key: thumbKey, ContentType: 'image/webp' }),
        { expiresIn: 600 }
      );
      return NextResponse.json({ key, uploadUrl, contentType, thumbKey, thumbUploadUrl });
    }
    return NextResponse.json({ key, uploadUrl, contentType });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
