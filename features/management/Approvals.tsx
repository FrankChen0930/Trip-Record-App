'use client';
import { captureSessionOperation, type SessionOperation } from '@/features/auth/sessionBoundary';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card } from '@/components/ui';
import { invitationsApi } from '@/features/invitations/api';
import { membershipErrorMessage } from '@/features/invitations/errors';
import type { CurrentMembership } from '@/features/memberships/api';
import { canManageGroup } from './model';
import { Loading, Failure, Confirmation } from './ui';
interface Outcome { id: string; label: string; ok: boolean; rejected?: boolean; error?: string }
export default function Approvals({ me }: { me: CurrentMembership }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<Outcome[]>([]);
  const [action, setAction] = useState<{ ids: string[]; reject: boolean; operation: SessionOperation } | null>(null);
  const applications = useQuery({ queryKey: ['phase1', me.id, 'pending'], queryFn: async () => {
    const operation = captureSessionOperation();
    const invites = (await operation.run(() => invitationsApi.list())).filter(i => canManageGroup(me, i.groupId));
    const rows = [];
    for (const invite of invites) for (const row of await operation.run(() => invitationsApi.applications(invite.id))) if (row.status === 'pending') rows.push({ ...row, expired: Date.parse(invite.expiresAt) <= Date.now(), revoked: !!invite.revokedAt });
    return rows;
  }, retry: false });
  const mutation = useMutation({ mutationFn: async () => {
    if (!action) return [];
    if (action.reject) { await action.operation.run(() => invitationsApi.reject(action.ids[0])); return [{ id: action.ids[0], ok: true as const, rejected: true, label: applications.data?.find(a => a.id === action.ids[0])?.nickname || '未提供暱稱' }]; }
    return (await action.operation.run(() => invitationsApi.batchApprove(action.ids))).map(row => ({ ...row, label: applications.data?.find(a => a.id === row.id)?.nickname || '未提供暱稱' }));
  }, onSuccess: async rows => { setResults(rows); setSelected([]); setAction(null); await client.invalidateQueries({ queryKey: ['phase1'] }); } });
  if (applications.isPending) return <Loading />;
  if (applications.isError) return <Failure retry={applications.refetch} />;
  const rows = applications.data;
  return <><p>一次最多選擇 100 筆。批准時會再次檢查期限、席次與權限。過期或撤銷的邀請請重新建立。</p>{mutation.isError && <p role="alert">{mutation.error.message}</p>}<Button disabled={!selected.length || mutation.isPending} onClick={() => { mutation.reset(); setAction({ operation: captureSessionOperation(), ids: selected, reject: false }); }}>批次批准（{selected.length}）</Button><div className="mgmt-list">{rows.map(row => <Card key={row.id}><label className="!flex items-center"><input type="checkbox" disabled={!selected.includes(row.id) && selected.length >= 100} checked={selected.includes(row.id)} onChange={e => setSelected(ids => e.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id))} /><strong>{row.nickname || '未提供暱稱'}</strong></label><p>{row.masked_email || '未提供信箱摘要'}</p><p>待審核{row.revoked ? ' · 邀請已撤銷' : row.expired ? ' · 邀請已過期，請重發' : ''}</p><div className="mgmt-actions"><Button onClick={() => { mutation.reset(); setAction({ operation: captureSessionOperation(), ids: [row.id], reject: false }); }}>批准</Button><Button variant="secondary" onClick={() => { mutation.reset(); setAction({ operation: captureSessionOperation(), ids: [row.id], reject: true }); }}>拒絕</Button></div></Card>)}</div>{!rows.length && <p>目前沒有待審核申請。</p>}
    {!!results.length && <div role="status"><h2>逐筆處理結果</h2>{results.map(row => <p key={row.id}>{row.label}：{row.ok ? (row.rejected ? '已拒絕' : '已批准') : membershipErrorMessage({ message: row.error })}</p>)}</div>}
    {action && <Confirmation message={`確定${action.reject ? '拒絕' : '批准'} ${action.ids.length} 筆申請？`} busy={mutation.isPending} onClose={() => setAction(null)} onConfirm={() => mutation.mutate()} />}</>;
}
