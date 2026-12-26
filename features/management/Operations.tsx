'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { captureSessionOperation, type SessionOperation } from '@/features/auth/sessionBoundary';
import { Button, Card, Badge, Input } from '@/components/ui';
import type { CurrentMembership } from '@/features/memberships/api';
import { computeStorageUsage, DEFAULT_USAGE_CONFIG } from '@/lib/server/usage';
import { managementApi, type RosterMember } from './api';
import { canManageGroup } from './model';
import { Confirmation, Failure, Loading } from './ui';
export function AddExistingMember({ me, groupId, members }: { me: CurrentMembership; groupId: string; members: RosterMember[] }) {
  const client = useQueryClient();
  const [target, setTarget] = useState('');
  const [confirm, setConfirm] = useState<{ operation: SessionOperation; target: string } | null>(null);
  const action = useMutation({ mutationFn: (a: NonNullable<typeof confirm>) => a.operation.run(() => managementApi.addExisting(groupId, a.target)), onSuccess: async () => { setConfirm(null); setTarget(''); await client.invalidateQueries({ queryKey: ['phase1'] }); } });
  return <><label>加入既有成員<select
    aria-label="加入既有成員"
    className="mgmt-select"
    value={target}
    onChange={e => setTarget(e.target.value)}><option value="">選擇可見且已綁定的成員</option>{members.filter(m => m.id !== me.id && m.user_id).map(m => <option key={m.id} value={m.id}>{m.nickname || '未命名成員'}</option>)}</select></label><p>只加入普通成員；使用中狀態由伺服器再次確認。重複加入不變更角色。</p><Button
      disabled={!target || action.isPending}
      onClick={() => setConfirm({ operation: captureSessionOperation(), target })}>加入朋友圈</Button>{action.isError && <p role="alert">加入失敗或沒有權限，請確認成員狀態後重試。</p>}{confirm && <Confirmation
        message="確定將此成員加入朋友圈？他將可回看群組分享的歷史旅程，但不自動成為同行者。"
        busy={action.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={() => action.mutate(confirm)} />}</>;
}
export function LegacyTriagePanel({ me }: { me: CurrentMembership }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['phase1', me.id, 'triage'], queryFn: async () => {
      const op = captureSessionOperation();
      return { legacy: await op.run(() => managementApi.legacy()), groups: await op.run(() => managementApi.groups()), members: await op.run(() => managementApi.members()) };
    }, retry: false
  });
  const [kind, setKind] = useState<'trip' | 'favorite'>('trip');
  const [target, setTarget] = useState(''); const [to, setTo] = useState(''); const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState<{ operation: SessionOperation; kind: 'trip' | 'favorite'; target: string; to: string; reason: string } | null>(null);
  const [assignment, setAssignment] = useState(''); const [undoReason, setUndoReason] = useState('');
  const [undoConfirmation, setUndoConfirmation] = useState<{ operation: SessionOperation; id: string; reason: string } | null>(null);
  const assign = useMutation({ mutationFn: (a: NonNullable<typeof confirmation>) => a.operation.run(() => managementApi.assignLegacy(a.kind, a.target, a.to, a.reason)), onSuccess: async id => { setConfirmation(null); setAssignment(id); setTarget(''); await client.invalidateQueries({ queryKey: ['phase1'] }); } });
  const undo = useMutation({ mutationFn: (a: NonNullable<typeof undoConfirmation>) => a.operation.run(() => managementApi.undoLegacy(a.id, a.reason)), onSuccess: async () => { setUndoConfirmation(null); setAssignment(''); await client.invalidateQueries({ queryKey: ['phase1'] }); } });
  if (query.isPending) return <Loading />;
  if (query.isError) return <Failure retry={query.refetch} />;
  const rows = kind === 'trip' ? query.data.legacy.trips.map(t => ({ id: t.id, label: t.name })) : query.data.legacy.favorites.map(f => ({ id: f.id, label: f.title }));
  const options = kind === 'trip' ? query.data.groups.filter(g => canManageGroup(me, g.id)).map(g => ({ id: g.id, label: g.name })) : query.data.members.filter(m => !!m.user_id).map(m => ({ id: m.id, label: m.nickname }));
  return <Card>
    <h2>歷史資料待整理</h2>
    <Badge tone="warning">待資料庫結構核對</Badge>
    <p>可整理旅程 {query.data.legacy.trips.length} 筆；收藏 {query.data.legacy.favorites.length} 筆。來源群組不明的旅程及無擁有者收藏，只能由平台擁有者在此流程核對與指派，並留下稽核紀錄。群組管理員只會取得可證明屬於所管理群組的紀錄；目前未核實來源的資料不列出。</p>
    <label>資料類型<select
      aria-label="資料類型"
      className="mgmt-select"
      value={kind}
      onChange={e => { setKind(e.target.value as 'trip' | 'favorite'); setTarget(''); setTo(''); }}><option value="trip">來源待核對的舊旅程（平台擁有者指派）</option><option value="favorite" disabled={me.platformRole !== 'owner'}>無擁有者的舊收藏（平台擁有者指派）</option></select></label>

    <label>待整理紀錄<select
      aria-label="待整理紀錄"
      className="mgmt-select"
      value={target}
      onChange={e => setTarget(e.target.value)}><option value="">請選擇</option>{rows.map(r => <option key={r.id} value={r.id}>{r.label || '未命名紀錄'}</option>)}</select></label>
    <label>{kind === 'trip' ? '指派朋友圈' : '指派擁有者'}<select
      aria-label={kind === 'trip' ? '指派朋友圈' : '指派擁有者'}
      className="mgmt-select"
      value={to}
      onChange={e => setTo(e.target.value)}><option value="">請選擇</option>{options.map(o => <option key={o.id} value={o.id}>{o.label || '未命名成員'}</option>)}</select></label>
    <label>指派原因<Input
      maxLength={500}
      value={reason}
      onChange={e => setReason(e.target.value)} /></label>
    <p>來源不明的旅程與收藏僅能由平台擁有者指派。旅程指派後保留私人狀態，不推測主辦人、同行名單或歷史帳務。收藏僅能由平台擁有者指派。</p>
    <Button
      disabled={!target || !to || !reason.trim() || assign.isPending}
      onClick={() => setConfirmation({ operation: captureSessionOperation(), kind, target, to, reason })}>指派歸屬</Button>
    {assignment && <p role="status">指派完成。操作編號：{assignment}</p>}{me.platformRole === 'owner' && <><label>復原操作編號<Input value={assignment} onChange={e => setAssignment(e.target.value)} /></label><label>復原原因<Input
      value={undoReason}
      maxLength={500}
      onChange={e => setUndoReason(e.target.value)} /></label><Button
        variant="secondary"
        disabled={!assignment || !undoReason.trim() || undo.isPending}
        onClick={() => setUndoConfirmation({ operation: captureSessionOperation(), id: assignment, reason: undoReason })}>復原指派</Button><p>若資料歸屬或同行關係已有後續變更，將拒絕復原；不恢復舊存取權。</p></>}
    {(assign.isError || undo.isError) && <p role="alert">操作失敗、資料已變更或沒有權限，請重新整理後再試。</p>}{confirmation && <Confirmation
      message="確定指派歸屬？此操作會留下稽核紀錄，請先核對歷史資料。"
      busy={assign.isPending}
      onClose={() => setConfirmation(null)}
      onConfirm={() => assign.mutate(confirmation)} />}{undoConfirmation && <Confirmation
        message="確定復原這次指派？資料將回到待整理狀態。"
        busy={undo.isPending}
        onClose={() => setUndoConfirmation(null)}
        onConfirm={() => undo.mutate(undoConfirmation)} />}</Card>;
}
export function StorageUsagePanel({ me }: { me: CurrentMembership }) {
  const query = useQuery({ queryKey: ['phase1', me.id, 'usage'], queryFn: () => captureSessionOperation().run(() => managementApi.usage()), retry: false });
  const [thresholds, setThresholds] = useState('70,85,95');
  const [reference, setReference] = useState('');
  if (query.isPending) return <Loading />;
  if (query.isError) return <Failure retry={query.refetch} />;
  let usage = query.data;
  let configError = false;
  try { usage = { ...computeStorageUsage(query.data.rows, { referenceBytes: reference ? Number(reference) : null, thresholds: thresholds.split(',').map(Number) as [number, number, number] }, query.data.at), rows: query.data.rows }; } catch { configError = true; }
  const size = (n: number | null) => n === null ? '未知' : `${n.toLocaleString('zh-TW')} 位元組（${(n / 1024 / 1024).toFixed(2)} MiB）`;
  const warning = { unknown: '未知', normal: '低於提醒門檻', notice: `注意：已達 ${usage.config.thresholds[0]}%`, warning: `警告：已達 ${usage.config.thresholds[1]}%`, critical: `嚴重警告：已達 ${usage.config.thresholds[2]}%` };
  const percent = usage.total.totalBytes === null || usage.config.referenceBytes === null ? '未知' : `${(usage.total.totalBytes / usage.config.referenceBytes * 100).toFixed(1)}%`;
  return <Card>
    <h2>儲存用量</h2>
    <p>照片共 {usage.total.photoCount} 筆；可識別物件 {usage.total.objectCount} 個。</p>

    <p>原檔：{size(usage.total.originalBytes)}；縮圖：{size(usage.total.thumbnailBytes)}；回收桶：{size(usage.total.recycledBytes)}；合計：{size(usage.total.totalBytes)}。</p>

    <p>統計時間：{new Date(usage.at).toLocaleString('zh-TW')}。來源為可核對的照片物件中繼資料，並非供應商完整用量；外部網址不計自有容量，共用物件避免重複計數。</p>

    <label>參考容量（位元組，僅本頁預覽）<Input
      type="number"
      min={1}
      value={reference}
      onChange={e => setReference(e.target.value)} /></label>

    <label>警告百分比（由小到大，以逗號分隔）<Input
      value={thresholds}
      onChange={e => setThresholds(e.target.value)}
      placeholder={DEFAULT_USAGE_CONFIG.thresholds.join(',')} /></label>
    {configError ? <p role="alert">請提供正整數容量，以及三個遞增的 1–100 百分比。</p> : <p role="status">參考容量使用率：{percent}；警告狀態：{warning[usage.total.warning]}。預設提醒門檻為 70%／85%／95%。</p>}
    {usage.total.totalBytes !== null && usage.config.referenceBytes !== null && <div
      className="ui-progress"
      role="progressbar"
      aria-label="參考容量使用率"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.round(usage.total.totalBytes / usage.config.referenceBytes * 100))}>
      <i style={{ width: `${Math.min(100, usage.total.totalBytes / usage.config.referenceBytes * 100)}%` }} />
    </div>}

    <p>容量與門檻僅供本頁預覽，永不因用量阻擋上傳。</p>

    <div className="mgmt-list">{usage.trips.map(t => <p key={t.id}>旅程 {t.id}：{t.photoCount} 張／筆，容量 {size(t.totalBytes)}</p>)}{usage.groups.map(g => <p key={g.id}>朋友圈 {g.id === 'unknown' ? '待整理' : g.id}：{g.photoCount} 張／筆，容量 {size(g.totalBytes)}</p>)}{usage.uploaders.map(u => <p key={u.id}>上傳者 {u.id === 'unknown' ? '未知' : u.id}：{u.photoCount} 張／筆，容量 {size(u.totalBytes)}</p>)}</div>
  </Card>;
}
export function MaintenanceStub() {
  const [requested, setRequested] = useState(false);
  return <Card>
    <h2>平台擁有者維護模式</h2>
    <p>單一旅程、預設唯讀、15 分鐘（最多 30 分鐘）；需重新驗證與原因，每次讀取都留紀錄。MCP 無法進入或繼承。</p>
    <Button variant="secondary" onClick={() => setRequested(true)}>準備進入維護模式</Button>
    {requested && <div role="status">
      <Badge tone="warning">維護模式尚未啟用</Badge>
      <p>人類重新驗證與獨立通道尚未接通，目前不會取得額外權限。</p>
      <Button variant="secondary" onClick={() => setRequested(false)}>結束準備</Button>
    </div>}</Card>;
}
