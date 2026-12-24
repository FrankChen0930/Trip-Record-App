'use client';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { storageMediaPath } from '@/lib/storageMedia';
import { useSessionStore } from '@/stores/session';

export function useCoverUrl(value: string | null | undefined) {
  const user = useSessionStore(state => state.member?.user_id);
  const path = storageMediaPath(value ?? '', 'trip-covers', process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
  const query = useQuery({ queryKey: ['cover-url', user, path], enabled: !!path && !!user,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('trip-covers').createSignedUrl(path!, 900);
      if (error || !data?.signedUrl) throw new Error('無法載入封面');
      return data.signedUrl;
    }, staleTime: 840_000, refetchInterval: 840_000, retry: false });
  return path ? query.data : value || undefined;
}
