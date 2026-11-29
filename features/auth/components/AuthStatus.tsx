'use client';

import Link from 'next/link';
import { useState } from 'react';
import { LogIn, LogOut, UserCircle } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useMembers } from '@/features/members/hooks/useMembers';
import { useSession } from '../hooks/useSession';
import { authApi } from '../api';

// 側邊欄的登入狀態入口：未登入顯示「登入」連結，
// 已登入顯示綁定成員的暱稱（尚未綁定則顯示 email）與登出鈕。
export function AuthStatus({ onNavigate }: { onNavigate?: () => void }) {
  const { session, loading } = useSession();
  const { data: members = [] } = useMembers();
  const { toast } = useToast();
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);

  if (loading) return null;

  if (!session) {
    return (
      <Link
        href="/login"
        onClick={onNavigate}
        className="flex items-center gap-3 py-3 px-4 rounded-2xl text-[var(--color-ink-muted)] hover:bg-[var(--color-bg-page)] hover:text-[var(--color-ink)] transition-all"
      >
        <LogIn className="w-5 h-5 flex-shrink-0" />
        <div>
          <span className="text-sm font-bold block">登入</span>
          <span className="text-[11px] font-medium">Sign in</span>
        </div>
      </Link>
    );
  }

  const me = members.find((m) => m.user_id === session.user.id);
  const displayName = me?.nickname ?? session.user.email ?? '已登入';
  const avatarUrl = session.user.user_metadata?.avatar_url;
  const showAvatar = typeof avatarUrl === 'string' && /^https?:\/\//i.test(avatarUrl) && avatarUrl !== failedAvatar;

  const handleSignOut = async () => {
    const { error } = await authApi.signOut();
    if (error) {
      toast(`登出失敗：${error.message}`, 'error');
      return;
    }
    if (typeof localStorage !== 'undefined') localStorage.removeItem('my_member_id');
    toast('已登出', 'info');
    onNavigate?.();
  };

  return (
    <div className="flex items-center gap-3 py-3 px-4 rounded-2xl bg-[var(--color-bg-page)]">
      {showAvatar ? (
        // 外部頭像沿用原生圖片，以支援各 Google 帳號的圖片網址。
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" referrerPolicy="no-referrer" width={24} height={24}
          className="w-6 h-6 rounded-full object-cover flex-shrink-0" onError={() => setFailedAvatar(avatarUrl)} />
      ) : (
        <UserCircle className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--color-primary)' }} />
      )}
      <div className="flex-1 min-w-0">
        <span className="text-sm font-bold block truncate" style={{ color: 'var(--color-ink)' }}>{displayName}</span>
        <span className="text-[11px] font-medium block truncate" style={{ color: 'var(--color-ink-muted)' }}>{session.user.email}</span>
      </div>
      <button
        onClick={handleSignOut}
        title="登出"
        className="w-8 h-8 flex-shrink-0 flex items-center justify-center rounded-xl text-[var(--color-ink-muted)] hover:text-red-500 hover:bg-red-50 transition-all"
      >
        <LogOut className="w-4 h-4" />
      </button>
    </div>
  );
}
