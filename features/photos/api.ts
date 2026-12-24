import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { authFetch } from '@/lib/authFetch';
export { thumbKeyFor, isVideoPath } from './lib/keys';
import { supabase } from '@/lib/supabase/client';
import type { Photo } from '@/lib/types';

export const photosApi = {
  list: (tripId: string) =>
    supabase.from('trip_photos').select('*').eq('trip_id', tripId)
      .order('created_at', { ascending: true }),

  insert: (rows: Array<Pick<Photo, 'trip_id' | 'day' | 'url' | 'is_storage'> & { storage_path?: string }>) =>
    supabase.from('trip_photos').insert(rows),

  removeRow: (id: string) =>
    supabase.from('trip_photos').delete().eq('id', id),

  // 跟後端要 presigned PUT URL
  presign: async (tripId: string, day: number, ext: string, size: number, type: string, thumbSize?: number) => {
    const operation = captureSessionOperation();
    const res = await operation.run(() => authFetch('/api/photos/presign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tripId, day, ext, size, type, withThumb: !!thumbSize, thumbSize }),
    }));
    const json = await operation.run(() => res.json());
    if (!res.ok) throw new Error(json.error ?? `presign 失敗（${res.status}）`);
    return json as { key: string; uploadUrl: string; contentType: string; thumbUploadUrl?: string; thumbKey?: string };
  },

  uploadToR2: async (uploadUrl: string, blob: Blob, contentType: string) => {
    const operation = captureSessionOperation();
    const res = await operation.run(() => fetch(uploadUrl, {
      method: 'PUT',
      signal: operation.signal,
      headers: { 'Content-Type': contentType },
      body: blob,
    }));
    if (!res.ok) throw new Error(`R2 上傳失敗（${res.status}）`);
  },

  deleteObject: async (photoId: string) => {
    const operation = captureSessionOperation();
    const res = await operation.run(() => authFetch('/api/photos/object', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photoId }),
    }));
    if (!res.ok) {
      const json = await operation.run(() => res.json().catch(() => ({})));
      throw new Error(json.error ?? `R2 刪除失敗（${res.status}）`);
    }
  },
};
