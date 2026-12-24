'use client';
import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useState } from 'react';
import { Button, Card, Input } from '@/components/ui';
import { invitationsApi, type CreatedInvitation } from '@/features/invitations/api';
import type { RosterMember } from './api';
import OneTimeLink from './OneTimeLink';
export default function ExistingTripInvitation({ tripId, groupId, members }: { tripId: string; groupId: string; members: RosterMember[] }) {
  const [memberId, setMemberId] = useState('');
  const [mode, setMode] = useState<'review' | 'email_bound'>('review');
  const [email, setEmail] = useState('');
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dismissed, setDismissed] = useState(false);
  async function submit(e: React.FormEvent) {
    const operation = captureSessionOperation();
    e.preventDefault(); setBusy(true); setError('');
    try {
      setCreated(await operation.run(() => invitationsApi.create({ target: { type: 'trip', tripId, groupId }, existingMemberId: memberId, mode, maxUses: 1, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(), ...(mode === 'email_bound' ? { boundEmail: email } : {}) })));
    } catch (e) { if (isSessionChangedError(e)) return; setError(e instanceof Error ? e.message : '建立邀請失敗，請重試。'); }
    finally { if (!operation.signal.aborted) setBusy(false); }
  }
  if (created) return <OneTimeLink token={created.token} onDismiss={() => { setCreated(null); setDismissed(true); }} />;
  return <Card><h2>邀請跨朋友圈的既有成員</h2>
    <p>僅列出你可見的已綁定成員。指定本人接受後只取得本趟同行資格，不加入朋友圈、不授予新人平台資格。伺服器會確認帳號仍在使用中。</p>
    {dismissed && <p role="status">連結已隱藏，無法再次查看；需要新連結請重新建立。</p>}
    <form onSubmit={submit}>
      <label>指定既有成員<select required value={memberId} onChange={e => setMemberId(e.target.value)}><option value="">請選擇</option>{members.map(m => <option key={m.id} value={m.id}>{m.nickname || '未命名成員'}</option>)}</select></label>
      <label>既有成員驗證模式<select value={mode} onChange={e => setMode(e.target.value as 'review' | 'email_bound')}><option value="review">審核</option><option value="email_bound">指定信箱</option></select></label>
      {mode === 'email_bound' && <label>既有成員指定信箱<Input required type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>}
      <p>有效 7 天，限指定成員 1 人。</p>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy || !memberId}>{busy ? '建立中…' : '建立指定成員旅程邀請'}</Button>
    </form>
  </Card>;
}
