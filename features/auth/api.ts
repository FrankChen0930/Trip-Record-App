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

  // 寄送 Magic Link 登入信
  sendMagicLink: (email: string) =>
    supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    }),

  signOut: () => supabase.auth.signOut(),

  claimVerifiedEmail: () => supabase.rpc('app_claim_member_by_verified_email'),
};
