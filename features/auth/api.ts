import { localAuthEnabled } from '@/lib/env/local.mjs';
import { supabase } from '@/lib/supabase/client';

export const authApi = {
  // 交由 Supabase 導向 Google，登入後回到本站首頁。
  signInWithGoogle: () =>
    supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/',
        queryParams: { prompt: 'select_account' },
      },
    }),

  signInLocal: (email: string, password: string) => {
    if (!localAuthEnabled({ NEXT_PUBLIC_LOCAL_AUTH: process.env.NEXT_PUBLIC_LOCAL_AUTH,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL, NODE_ENV: process.env.NODE_ENV })) {
      throw new Error('本機測試登入未啟用');
    }
    return supabase.auth.signInWithPassword({ email, password });
  },

  signOut: () => supabase.auth.signOut(),

  claimVerifiedEmail: () => supabase.rpc('app_claim_member_by_verified_email'),
};
