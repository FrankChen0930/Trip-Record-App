import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';

// 成員名冊資料存取。
export const membersApi = {
  list: async () => {
    const operation = captureSessionOperation();
    const result = await operation.run(() => supabase.rpc('app_list_members'));
    if (result.error?.code !== 'PGRST202') return result;
    // Compatibility window before SQL rollout; no sensitive columns requested.
    return operation.run(() => supabase.from('trip_members').select('id,nickname,real_name,role,user_id,created_at').order('created_at'));
  },

  create: (payload: { real_name: string; nickname: string }) =>
    supabase.from('trip_members').insert([payload]).select('id,nickname,real_name,role,user_id,created_at').single(),

  remove: (id: string) =>
    supabase.from('trip_members').delete().eq('id', id).select('id'),
};
