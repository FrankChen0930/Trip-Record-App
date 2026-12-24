import { isPhotoObjectKey, thumbKeyFor, isVideoPath } from '@/features/photos/lib/keys';
import { requireMember, requireTrip, authErrorResponse, AccessError } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getR2Client, R2_BUCKET } from '@/lib/r2';

// Requires a live accessible photo row. Never accepts an unreferenced arbitrary key.
export async function DELETE(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    const auth = await requireMember(req);
    const { photoId } = await req.json();
    if (typeof photoId !== 'string') return NextResponse.json({ error: 'INVALID_PHOTO' }, { status: 400 });
    const { data: photo, error } = await auth.client.from('trip_photos').select('*').eq('id', photoId).maybeSingle();
    if (error) throw new AccessError('AUTHORIZATION_UNAVAILABLE', 503);
    if (!photo) throw new AccessError('PHOTO_FORBIDDEN', 403);
    await requireTrip(auth, photo.trip_id);
    // No uploader column in inferred schema. Dump review must confirm before deployment.
    if (photo.is_storage) {
      if (!isPhotoObjectKey(photo.storage_path) || !photo.storage_path.startsWith(`trips/${photo.trip_id}/`))
        throw new AccessError('INVALID_PHOTO_KEY', 400);
      // Retain DB row on R2 error so a retry remains authorized. R2 + Postgres cannot be atomic.
      const keys = [photo.storage_path, ...(!isVideoPath(photo.storage_path) ? [thumbKeyFor(photo.storage_path)] : [])];
      // Prevent dangling duplicate references: leave shared objects for controlled cleanup.
      const { data: refs, error: refsError } = await auth.client.from('trip_photos').select('id').eq('storage_path', photo.storage_path);
      if (refsError || refs?.length !== 1) throw new AccessError('SHARED_PHOTO_KEY', 409);
      for (const key of keys) await getR2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    }
    const { data: removed, error: deleteError } = await auth.client.from('trip_photos').delete().eq('id', photoId).select('id');
    if (deleteError || removed?.length !== 1) throw new AccessError('PHOTO_DELETE_FAILED', 409);
    return NextResponse.json({ ok: true });
  } catch (error) { return authErrorResponse(error); }
}
