'use client';
import TripInviteLanding from '@/features/travel-mates/TripInviteLanding';
import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth/hooks/useSession';
import { supabase } from '@/lib/supabase/client';
import { invitationsApi, type AcceptResult } from '@/features/invitations/api';
import { Button, Card, PageHead } from '@/components/ui';
import { membershipEnabled } from './hooks';
import { Loading } from './ui';
import { MODE_LABELS, TARGET_LABELS } from './model';
export default function InviteLanding({ token }: { token: string }) {
  return token.startsWith('m_') ? <TripInviteLanding key={token} token={token} /> : <ExistingInviteLanding token={token} />;
}
function ExistingInviteLanding({ token }: { token: string }) {
  const { session, loading } = useSession();
  const instance = useId();
  const client = useQueryClient();
  const [result, setResult] = useState<AcceptResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const preview = useQuery({ queryKey: ['phase1', session?.user.id, 'invite-preview', instance], queryFn: () => invitationsApi.preview(token), enabled: membershipEnabled && !!session, retry: false, gcTime: 0 });
  const own = useQuery({ queryKey: ['phase1', session?.user.id, 'own-applications'], queryFn: invitationsApi.myApplications, enabled: !!session && !!result && 'applicationId' in result, refetchInterval: 15000, retry: false });
  async function login() {
    const operation = captureSessionOperation();
    setError('');
    // Keep the bearer invitation only in this tab. OAuth receives a clean return URL.
    const popup = window.open('about:blank', 'trip-record-google-login', 'popup,width=500,height=700');
    if (!popup) { setError('請允許彈出視窗後，再按 Google 登入。'); return; }
    try {
      const { data, error } = await operation.run(() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + '/login', skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } }));
      if (error || !data.url) throw new Error('登入失敗');
      popup.opener = null;
      popup.location.href = data.url;
    } catch (e) { popup.close(); if (isSessionChangedError(e)) return; setError('無法開啟 Google 登入，請稍後重試。'); }
  }
  async function accept() {
    const operation = captureSessionOperation();
    setBusy(true); setError('');
    try { setResult(await operation.run(() => invitationsApi.accept(token))); await operation.run(() => client.invalidateQueries({ queryKey: ['phase1'] })); }
    catch (e) { if (isSessionChangedError(e)) return; setError(e instanceof Error ? e.message : '接受失敗，請重試。'); }
    finally { if (!operation.signal.aborted) setBusy(false); }
  }
  let status = result && 'applicationId' in result ? own.data?.find(a => a.id === result.applicationId)?.status ?? result.status : result?.status;
  if (status === 'approved') status = 'joined';
  return <div className="mgmt min-h-screen">
    <main className="mgmt-main">
      <PageHead scene="coast" title="旅伴邀請">下一段旅程，等你一起出發。</PageHead>
      <Card>
        {!membershipEnabled ? <p>邀請功能尚未開放。</p> : loading ? <Loading /> : !session ? <><h2>受邀加入 Trip Record</h2><p>登入後可預覽邀請。預覽不占用名額，明確接受後才會加入或送出申請。</p><Button onClick={() => void login()}>使用 Google 帳號登入</Button><p>登入會在另一個視窗開啟。完成後回到此頁繼續。</p></> : result ? <><h2>{status === 'pending' ? '申請已送出，待審核' : status === 'joined' || status === 'already_joined' ? '已加入' : status === 'rejected' ? '申請未通過' : '申請已結束'}</h2><p>{status === 'pending' ? '管理員批准後才會取得資格。你原有的平台資格不受影響。' : '可重新整理申請狀態，或聯絡管理員。'}</p>{own.isError && <p role="alert">申請狀態載入失敗。</p>}<Button variant="secondary" onClick={() => void own.refetch()}>更新申請狀態</Button>{['joined', 'already_joined'].includes(status ?? '') && <a className="mgmt-link" href="/members">前往成員名冊</a>}</> : preview.isError ? <><p role="alert">{preview.error.message}</p><Button variant="secondary" onClick={() => void preview.refetch()}>重新預覽</Button></> : preview.isPending ? <Loading /> : <><h2>{TARGET_LABELS[preview.data.targetType]}</h2><p>{MODE_LABELS[preview.data.mode]}邀請</p><p>有效至 {new Date(preview.data.expiresAt).toLocaleString('zh-TW')}</p><p>預覽不占用名額。</p>{!preview.data.available ? <p role="alert">邀請名額已滿。</p> : <Button disabled={busy} onClick={() => void accept()}>{busy ? '處理中…' : preview.data.mode === 'review' ? '送出加入申請' : '接受邀請'}</Button>}</>}
        {error && <p role="alert">{error}</p>}
      </Card>
    </main>
  </div>;
}
