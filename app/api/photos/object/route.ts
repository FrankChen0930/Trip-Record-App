import { isPhotoObjectKey, thumbKeyFor, isVideoPath } from '@/features/photos/lib/keys';
import { deletePhoto } from '@/features/photos/lib/deletePhoto';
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
    // Never infer authorship of historical photos. DB DELETE remains authoritative
    // for live ownership, lifecycle and organizer audit, including racing revocations.
    if (!photo.created_by) throw new AccessError('PHOTO_FORBIDDEN', 403);
    let keys: string[] = [];
    if (photo.is_storage) {
      if (!isPhotoObjectKey(photo.storage_path) || !photo.storage_path.startsWith(`trips/${photo.trip_id}/`))
        throw new AccessError('INVALID_PHOTO_KEY', 400);
      keys = [photo.storage_path, ...(!isVideoPath(photo.storage_path) ? [thumbKeyFor(photo.storage_path)] : [])];
    }
    // DB denial must leave all objects intact. Cleanup follows the authorized DB deletion.
    const failure = await deletePhoto(auth.client, photoId, keys,
      key => getR2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })));
    if (failure) throw new AccessError(failure.code, failure.status);
    return NextResponse.json({ ok: true });
  } catch (error) { return authErrorResponse(error); }
}
