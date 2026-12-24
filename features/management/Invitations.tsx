'use client';
import { captureSessionOperation, isSessionChangedError, type SessionOperation } from '@/features/auth/sessionBoundary';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Badge, Input } from '@/components/ui';
import { invitationsApi, type CreateInvitation, type CreatedInvitation } from '@/features/invitations/api';
import type { CurrentMembership } from '@/features/memberships/api';
import type { InviteMode, InviteTarget } from '@/lib/authz/types';
import { managementApi } from './api';
import { canManageGroup, invitationState, MODE_LABELS, TARGET_LABELS } from './model';
import { Loading, Failure, Confirmation } from './ui';
import OneTimeLink from './OneTimeLink';
export default function Invitations({ me }: { me: CurrentMembership }) {
  const client = useQueryClient();
  const params = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [revokeId, setRevokeId] = useState<{ id: string; operation: SessionOperation } | null>(null);
  const list = useQuery({ queryKey: ['phase1', me.id, 'invites'], queryFn: invitationsApi.list, retry: false });
  const options = useQuery({ queryKey: ['phase1', me.id, 'invite-options'], queryFn: async () => { const operation = captureSessionOperation(); return { groups: (await operation.run(() => managementApi.groups())).filter(g => canManageGroup(me, g.id)), trips: await operation.run(() => managementApi.trips()), members: await operation.run(() => managementApi.members()) }; }, retry: false });
  const revoke = useMutation({ mutationFn: (action: { id: string; operation: SessionOperation }) => action.operation.run(() => invitationsApi.revoke(action.id)), onSuccess: async () => { setRevokeId(null); await client.invalidateQueries({ queryKey: ['phase1'] }); } });
  if (list.isError || options.isError) return <Failure retry={() => { void list.refetch(); void options.refetch(); }} />;
  if (list.isPending || options.isPending) return <Loading />;
  return <>{creating ? <InvitationForm me={me} options={options.data} initialGroup={params.get('group')} onClose={() => setCreating(false)} onCreated={() => { void list.refetch(); }} /> : <Button onClick={() => setCreating(true)}>建立邀請</Button>}
    {revoke.isError && <p role="alert">{revoke.error.message}</p>}
    <div className="mgmt-list">{list.data.filter(i => canManageGroup(me, i.groupId)).map(i => <Card key={i.id}><h2>{options.data.groups.find(g => g.id === i.groupId)?.name || '朋友圈'} · {TARGET_LABELS[i.targetType]}</h2><Badge>{invitationState(i, list.dataUpdatedAt)}</Badge><p>{MODE_LABELS[i.mode]} · 已使用 {i.usedCount} / {i.maxUses} 人</p><p>到期：{new Date(i.expiresAt).toLocaleString('zh-TW')}</p>{!i.revokedAt && <Button variant="secondary" onClick={() => { revoke.reset(); setRevokeId({ id: i.id, operation: captureSessionOperation() }); }}>撤銷邀請</Button>}</Card>)}</div>{list.data.length === 0 && <p>尚未建立邀請。</p>}
    {revokeId && <Confirmation message="撤銷後不能再接受或批准待審申請，已加入成員資格保留。確定撤銷？" busy={revoke.isPending} onClose={() => setRevokeId(null)} onConfirm={() => revoke.mutate(revokeId)} />}</>;
}
function InvitationForm({ me, options, initialGroup, onClose, onCreated }: { me: CurrentMembership; options: { groups: { id: string; name: string }[]; trips: { id: string; name: string; group_id: string | null }[]; members: { id: string; nickname: string | null; user_id: string | null }[] }; initialGroup: string | null; onClose: () => void; onCreated: () => void }) {
  const [groupId, setGroup] = useState(options.groups.find(g => g.id === initialGroup)?.id ?? options.groups[0]?.id ?? '');
  const [target, setTarget] = useState<InviteTarget['type']>('group');
  const [mode, setMode] = useState<InviteMode>('review');
  const [tripId, setTrip] = useState('');
  const [email, setEmail] = useState('');
  const [binding, setBinding] = useState('');
  const [confirmBinding, setConfirmBinding] = useState(false);
  const [days, setDays] = useState(7);
  const [seats, setSeats] = useState(10);
  const [note, setNote] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [dismissed, setDismissed] = useState(false);
  // Deliberately no mutation cache: the raw token lives only in this mounted form.
  async function submit(e: React.FormEvent) {
    const operation = captureSessionOperation();
    e.preventDefault(); setBusy(true); setError('');
    const input: CreateInvitation = { target: target === 'group' ? { type: target, groupId } : { type: target, groupId, tripId }, mode, maxUses: mode === 'email_bound' ? 1 : seats, expiresAt: new Date(Date.now() + days * 86400000).toISOString(), note: [name, note].filter(Boolean).join('\n'), ...(mode === 'email_bound' ? { boundEmail: email, bindingMemberId: binding || undefined, confirmPrivilegedBinding: confirmBinding } : {}) };
    try { setCreated(await operation.run(() => invitationsApi.create(input))); onCreated(); } catch (e) { if (isSessionChangedError(e)) return; setError(e instanceof Error ? e.message : '建立失敗，請重試。'); } finally { if (!operation.signal.aborted) setBusy(false); }
  }
  if (dismissed) return <Card><p>邀請連結已隱藏，無法再次顯示。需要新連結請重新建立邀請。</p><Button onClick={onClose}>完成</Button></Card>;
  if (created) return <OneTimeLink token={created.token} onDismiss={() => { setCreated(null); setDismissed(true); }} />;
  return <Card><h2>建立邀請</h2><form onSubmit={submit}>
    <label>邀請名稱<Input value={name} maxLength={100} onChange={e => setName(e.target.value)} /></label>
    <label>朋友圈<select required value={groupId} onChange={e => { setGroup(e.target.value); setTrip(''); }}>{options.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
    <label>邀請目標<select value={target} onChange={e => setTarget(e.target.value as InviteTarget['type'])}>{Object.entries(TARGET_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    {target !== 'group' && <label>旅程<select required value={tripId} onChange={e => setTrip(e.target.value)}><option value="">請選擇</option>{options.trips.filter(t => t.group_id === groupId).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    <label>驗證模式<select value={mode} onChange={e => { setMode(e.target.value as InviteMode); setBinding(''); setConfirmBinding(false); }}>{Object.entries(MODE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    {mode === 'quick' && <p>快速連結可以被轉傳，取得有效連結並完成 Google 驗證的人可自行接受。請謹慎分享。</p>}
    {mode === 'email_bound' && <><label>指定信箱<Input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label><p>指定信箱限一人；既有成員登入接受後保留原成員身分。</p><label>綁定歷史成員（選填）<select value={binding} onChange={e => { setBinding(e.target.value); setConfirmBinding(false); }}><option value="">不指定</option>{options.members.filter(m => !m.user_id).map(m => <option key={m.id} value={m.id}>{m.nickname || '未命名成員'}</option>)}</select></label>{binding && me.platformRole === 'owner' && <label className="!flex items-start"><input type="checkbox" checked={confirmBinding} onChange={e => setConfirmBinding(e.target.checked)} />已核對此歷史身分；若為 Owner／管理員，明確確認綁定。</label>}</>}
    <label>有效天數<Input type="number" required min={1} max={365} value={days} onChange={e => setDays(Number(e.target.value))} /></label>
    <label>人數上限<Input type="number" required min={1} value={mode === 'email_bound' ? 1 : seats} disabled={mode === 'email_bound'} onChange={e => setSeats(Number(e.target.value))} /></label>
    <label>備註<Input maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}<div className="mgmt-actions"><Button disabled={busy || !groupId} type="submit">{busy ? '建立中…' : '產生邀請連結'}</Button><Button variant="secondary" type="button" disabled={busy} onClick={onClose}>取消</Button></div></form></Card>;
}
