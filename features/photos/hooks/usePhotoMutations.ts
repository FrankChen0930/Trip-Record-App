import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { photosApi } from '../api';
import { compressToWebp, makeThumbnail, fileExt, isVideoFile } from '../lib/compress';
import type { Photo } from '@/lib/types';

// 上傳多個檔案到 R2：照片先壓 WebP，影片原檔直傳；全部成功的批次 insert DB。
// progress 回報「第幾個 / 總數」供 UI 顯示。
export function useUploadPhotos(tripId: string | undefined) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const mutation = useMutation({
    mutationFn: async (vars: { files: File[]; day: number }) => {
      const operation = captureSessionOperation();
      const { files, day } = vars;
      const rows: Array<Pick<Photo, 'trip_id' | 'day' | 'url' | 'is_storage'> & { storage_path: string }> = [];
      const failed: string[] = [];
      setProgress({ done: 0, total: files.length });

      for (const file of files) {
        try {
          const video = isVideoFile(file);
          const blob = video ? file : await operation.run(() => compressToWebp(file));
          const ext = video ? (fileExt(file.name) || 'mp4') : (blob === file ? (fileExt(file.name) || 'jpg') : 'webp');
          const thumb = !video ? await operation.run(() => makeThumbnail(file).catch(() => null)) : null;
          const { key, uploadUrl, contentType, thumbUploadUrl } = await operation.run(() => photosApi.presign(tripId as string, day, ext, blob.size, blob.type, thumb?.size));
          await operation.run(() => photosApi.uploadToR2(uploadUrl, blob, contentType));
          if (thumb && thumbUploadUrl) {
            try {
              await operation.run(() => photosApi.uploadToR2(thumbUploadUrl, thumb, 'image/webp'));
            } catch (error) {
              if (isSessionChangedError(error)) throw error;
              // 縮圖失敗仍保留原圖，網格載入失敗時會回退。
              console.warn('縮圖上傳失敗，改用原圖', error);
            }
          }
          rows.push({ trip_id: tripId as string, day, url: '', storage_path: key, is_storage: true });
        } catch (e) {
          if (isSessionChangedError(e)) throw e;
          console.error('upload failed:', file.name, e);
          failed.push(file.name);
        } finally {
          setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
        }
      }

      if (rows.length > 0) {
        try {
          const { error } = await operation.run(() => photosApi.insert(rows));
          if (error) throw error;
        } catch (error) {
          if (isSessionChangedError(error)) throw error;
          // Unreferenced uploads are not deletable through the public API.
          // Report failure; owner performs bounded orphan cleanup after inventory.
          throw error;
        }
      }
      return { uploaded: rows.length, failed };
    },
    onSettled: () => {
      setProgress(null);
      queryClient.invalidateQueries({ queryKey: ['photos', tripId] });
    },
  });

  return { ...mutation, progress };
}

// 貼外部連結（Google Drive / 相簿等）。
export function useAddPhotoLink(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { url: string; day: number }) => {
      const operation = captureSessionOperation();
      const { error } = await operation.run(() => photosApi.insert([{
        trip_id: tripId as string,
        day: vars.day,
        url: vars.url,
        is_storage: false,
      }]));
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['photos', tripId] }),
  });
}

// 刪除照片：先刪 DB row，避免留下指向不存在檔案的照片。
export function useDeletePhoto(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (photo: Photo) => {
      const operation = captureSessionOperation();
      await operation.run(() => photosApi.deleteObject(photo.id));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['photos', tripId] }),
  });
}
