'use client';
import { assertSessionGeneration, sessionGeneration } from '@/features/auth/sessionBoundary';
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionStore } from '@/stores/session';
import { authFetch } from '@/lib/authFetch';
import { supabase } from '@/lib/supabase/client';
import { storageMediaPath } from '@/lib/storageMedia';
import { MediaCache, type MediaUrls } from '../lib/mediaCache';
import type { Photo } from '@/lib/types';

export function useMediaUrls(tripId: string | undefined, photos: Photo[], variant: 'thumb' | 'original') {
  const user = useSessionStore(state => state.member?.user_id);
  const queryClient = useQueryClient();
  const cache = useMemo(() => new MediaCache(async ids => {
    const generation = sessionGeneration();
    if (!user) throw new Error('請先登入');
    const selected = photos.filter(photo => ids.includes(photo.id));
    const result: MediaUrls = {};
    const r2 = selected.filter(photo => photo.is_storage).map(photo => photo.id);
    if (r2.length) {
      const response = await authFetch('/api/photos/urls', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId, photoIds: r2, variant }), cache: 'no-store' });
      if (!response.ok) throw new Error('無法載入媒體');
      Object.assign(result, await response.json());
    }
    await Promise.all(selected.filter(photo => !photo.is_storage).map(async photo => {
      assertSessionGeneration(generation);
      const path = storageMediaPath(photo.url, 'trip-photos', process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
      if (path) {
        const { data, error } = await supabase.storage.from('trip-photos').createSignedUrl(path, 900);
        if (error || !data?.signedUrl) throw new Error('無法載入媒體');
        result[photo.id] = { url: data.signedUrl, expiresAt: Date.now() + 900_000 };
      } else result[photo.id] = { url: photo.url, expiresAt: Date.now() + 900_000 };
    }));
    assertSessionGeneration(generation);
    return result;
  }), [user, tripId, photos, variant]);
  const ids = photos.map(photo => photo.id);
  const queryKey = ['media-urls', user, tripId, variant, ids];
  const query = useQuery({ queryKey, enabled: !!tripId && !!user && !!ids.length,
    queryFn: async ({ signal }) => {
      const result = await cache.load(ids);
      signal.throwIfAborted();
      return result;
    }, staleTime: 840_000, refetchInterval: 840_000, retry: false });
  return { urls: query.data ?? {}, error: query.isError || (query.isSuccess && ids.some(id => !query.data[id])),
    refresh: async (id: string) => {
      try {
        const result = await cache.refreshOnce(id);
        if (!result[id]) return false;
        if (useSessionStore.getState().member?.user_id !== user) return false;
        queryClient.setQueryData<MediaUrls>(queryKey, old => ({ ...old, ...result }));
        return true;
      } catch { return false; }
    } };
}
