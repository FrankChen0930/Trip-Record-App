'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button, Card, Input } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { useSession } from '@/features/auth/hooks/useSession';
import { authApi } from '@/features/auth/api';
import { authErrorMessage } from '@/features/auth/errors';
import styles from '@/app/login/login.module.css';

export default function LoginScreen() {
  const { session, loading } = useSession();
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [emailExpanded, setEmailExpanded] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  const handleGoogleSignIn = async () => {
    if (redirecting || sending) return;
    setRedirecting(true);
    try {
      const { error } = await authApi.signInWithGoogle();
      if (error) throw error;
      // 成功後保持載入狀態，等待瀏覽器完成導向。
    } catch (error) {
      toast(authErrorMessage(error), 'error');
      setRedirecting(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (redirecting || sending) return;
    if (!email.trim()) { toast('請輸入 Email', 'warning'); return; }
    setSending(true);
    try {
      const { error } = await authApi.sendMagicLink(email.trim());
      if (error) throw error;
      setSent(true);
      toast('登入連結已寄出，請查收信箱', 'success');
    } catch (error) {
      toast(authErrorMessage(error), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSignOut = async () => {
    await authApi.signOut();
    if (typeof localStorage !== 'undefined') localStorage.removeItem('my_member_id');
    toast('已登出', 'info');
  };

  return (
    <div style={{ background: 'transparent', minHeight: '100vh' }} className="flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 style={{ color: 'var(--color-ink)' }} className="text-2xl font-black mb-1 text-center">Trip Record</h1>
        <p style={{ color: 'var(--color-ink-muted)' }} className="text-xs text-center mb-8">使用 Google 帳號登入，或選擇 Email 登入連結</p>

        <Card>
          {loading ? (
            <p style={{ color: 'var(--color-ink-muted)' }} className="text-sm text-center py-4">載入中…</p>
          ) : session ? (
            <div className="flex flex-col gap-4">
              <div>
                <p style={{ color: 'var(--color-ink-muted)' }} className="text-xs">已登入</p>
                <p style={{ color: 'var(--color-ink)' }} className="font-bold text-sm break-all">{session.user.email}</p>
              </div>
              <Link href="/"><Button style={{ width: '100%' }}>進入首頁</Button></Link>
              <Button variant="secondary" style={{ width: '100%' }} onClick={handleSignOut}>登出</Button>
            </div>
          ) : sent ? (
            <div className="text-center py-2">
              <p style={{ color: 'var(--color-ink)' }} className="font-bold text-sm mb-2">信件已寄出 📮</p>
              <p style={{ color: 'var(--color-ink-muted)' }} className="text-xs leading-relaxed">
                請到 <span className="font-bold break-all">{email}</span> 收信，點擊連結即可登入。
              </p>
              <button onClick={() => setSent(false)} style={{ color: 'var(--color-primary-strong)' }} className="text-xs underline mt-4">用其他 email</button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <button type="button" onClick={handleGoogleSignIn} disabled={redirecting || sending}
                aria-busy={redirecting}
                className={`${styles.googleButton} flex min-h-11 w-full items-center justify-center gap-2.5 rounded-full px-3 py-2.5 text-sm font-medium hover:opacity-90 disabled:opacity-60 disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]`}>
                <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 38.03 46.98 31.87 46.98 24.55Z" />
                  <path fill="#FBBC05" d="M10.53 28.59C10.05 27.14 9.77 25.6 9.77 24s.28-3.14.76-4.59l-7.98-6.19A23.87 23.87 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
                </svg>
                <span role="status">{redirecting ? '正在前往 Google…' : '使用 Google 帳號登入'}</span>
              </button>
              <div className="flex items-center gap-3 text-xs text-[var(--color-ink-muted)]">
                <span className="h-px flex-1 bg-[var(--color-border-strong)]" />或<span className="h-px flex-1 bg-[var(--color-border-strong)]" />
              </div>
              <button type="button" aria-expanded={emailExpanded} aria-controls="email-login-form"
                disabled={redirecting || sending} onClick={() => setEmailExpanded(!emailExpanded)}
                className="min-h-11 text-sm underline underline-offset-4 text-[var(--color-primary-strong)] disabled:opacity-60 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
                用 Email 登入連結
              </button>
              {emailExpanded && (
                <form id="email-login-form" onSubmit={handleSend} className="flex flex-col gap-4">
                  <label htmlFor="login-email" className="text-xs text-[var(--color-ink-muted)]">Email</label>
                  <Input id="login-email" name="email" type="email" autoComplete="email" required
                    value={email} disabled={redirecting || sending}
                    onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus />
                  <Button type="submit" variant="secondary" disabled={sending || redirecting} style={{ width: '100%' }}>
                    {sending ? '寄送中…' : '寄送登入連結'}
                  </Button>
                </form>
              )}
            </div>
          )}
        </Card>

        <p style={{ color: 'var(--color-ink-muted)' }} className="text-[11px] text-center mt-6 leading-relaxed">
          請使用管理員預先指定的信箱登入。<br />首次登入會以已驗證信箱確認成員資格；如未獲授權，請聯絡管理員。
        </p>
      </div>
    </div>
  );
}
