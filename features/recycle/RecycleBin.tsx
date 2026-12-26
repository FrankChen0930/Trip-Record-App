'use client';
import '@/features/management/style.css';
import { recycleErrorMessage } from './errors';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useRecycle } from './hooks';
import { RECYCLE_BIN } from '@/lib/featureFlags';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import Modal from '@/components/Modal';
import { ArchiveRestore, MapPin, NotebookPen, Receipt, Ticket, Route, History } from 'lucide-react';
import { Badge, Disclosure, EmptyState, Notice, PageHead } from '@/components/ui';
import { sceneFor } from '@/lib/scene';
import type { RecycledRow } from './api';
export function RecycleEntry({tripId}:{tripId:string}) {
 return RECYCLE_BIN?<Link className="ui-chip" href={`/trip/${tripId}/recycle`}>回收桶與版本</Link>:null;
}
export default function RecycleBin({ tripId }: { tripId: string }) {
  const trip = useTrip(tripId), { myId } = useCurrentMember();
  const { rows, snapshots, mutation } = useRecycle(tripId, trip.data?.version);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const [restore, setRestore] = useState<RecycledRow | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  if (!RECYCLE_BIN) return <p className="p-6">回收桶尚未啟用</p>;
  const locked = !trip.data || ['completed', 'archived'].includes(trip.data.manual_lifecycle ?? trip.data.lifecycle ?? '');
  const error = mutation.error?.message;
  const icons = { candidate: MapPin, itinerary: Route, memo: NotebookPen, expense: Receipt, wallet: Ticket };
  return (
    <main className="b2-page ui-page max-w-3xl space-y-4">
      <PageHead
        scene={sceneFor(trip.data?.name)}
        title="回收桶與版本"
        actions={<Link href={`/trip/${tripId}`} className="ui-glass">返回旅程</Link>}>
        讓重要的旅行紀錄，還有回頭的機會。
      </PageHead>
      <Notice>刪除後 30 天內可復原。復原需符合目前權限；已到期的資料不再提供復原。這裡不提供永久刪除操作。</Notice>
      {rows.isPending && <p role="status">載入回收桶…</p>}
      {rows.isError && <p role="alert">無法讀取回收桶，請確認目前同行資格與旅程狀態。<Button onClick={() => rows.refetch()}>重試</Button></p>}
      {error && <p role="alert">{recycleErrorMessage({ message: error })}</p>}
      {rows.data?.length === 0 && <EmptyState place="park" title="回收桶目前是空的">刪除的紀錄會暫存在這裡。</EmptyState>}
      {rows.data?.map(row => {
        const Icon = icons[row.kind];
        const remaining = Math.max(0, Math.ceil((Date.parse(row.expires_at) - now) / 86400000));
        return <Card key={row.id} className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="ui-bubble"><Icon aria-hidden="true" /></span>
            <h2 className="flex-1 min-w-0 break-words font-bold text-lg">{row.title}</h2>
            <Badge tone={remaining <= 7 ? 'warning' : 'neutral'}>還剩 {remaining} 天</Badge>
          </div>
          <p className="ui-muted">刪除時間：<time dateTime={row.deleted_at}>{new Date(row.deleted_at).toLocaleString('zh-TW')}</time></p>
          <p className="ui-muted">復原期限：<time dateTime={row.expires_at}>{new Date(row.expires_at).toLocaleString('zh-TW')}</time></p>
          <div className="ui-progress" aria-hidden="true">
            <i style={{ width: `${Math.min(100, remaining / 30 * 100)}%` }} />
          </div>
          <Button
            aria-label={`復原 ${row.title}`}
            icon={<ArchiveRestore aria-hidden="true" />}
            disabled={locked || mutation.isPending || Date.parse(row.expires_at) <= now}
            onClick={() => setRestore(row)}>復原</Button>
        </Card>;
      })}
      <div className="ui-section-head pt-6">
        <h2 className="text-xl font-bold">正式行程版本</h2>
        <History aria-hidden="true" />
      </div>
      <p className="ui-muted">復原會建立新方案與版本，保留舊方案、付款、個人票券與足跡。</p>
      {snapshots.isError && <p role="alert">版本載入失敗<Button onClick={() => snapshots.refetch()}>重試版本</Button></p>}
      {snapshots.data?.length === 0 && <EmptyState place="ticket" title="尚無正式行程快照；切換方案時會自動保存。" />}
      <div className="border-l-2 border-[var(--color-border-brand)] pl-4 space-y-4">
        {snapshots.data?.map(s => <Card key={s.id} className="space-y-3">
          <Badge tone="neutral">版本 {s.version}</Badge>
          <p><time dateTime={s.created_at}>{new Date(s.created_at).toLocaleString('zh-TW')}</time>{s.restored_from ? ' · 復原版本' : ''}</p>
          <Disclosure summary="比較版本資訊">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="ui-muted">目前版本</dt>
                <dd className="font-bold">{trip.data?.version ?? '尚未載入'}</dd>
              </div>
              <div>
                <dt className="ui-muted">此快照版本</dt>
                <dd className="font-bold">{s.version}</dd>
              </div>
            </dl>
            <p className="ui-muted mt-3">此處僅比較版本資訊。復原時會另存目前正式行程，保留現有付款、票券與足跡。</p>
          </Disclosure>
          <Button
            aria-label={`復原版本 ${s.version}`}
            variant="secondary"
            disabled={locked || mutation.isPending || trip.data?.organizer_member_id !== myId}
            onClick={() => setSnapshot(s.id)}>復原此版本</Button>
        </Card>)}
      </div>
      <Modal
        isOpen={!!restore}
        onClose={() => setRestore(null)}
        title="確認復原紀錄">
        <p className="mb-4">復原「{restore?.title}」？將依目前權限與版本再次確認。</p>
        {error && <p role="alert">{recycleErrorMessage({ message: error })}</p>}
        <div className="flex gap-2">
          <Button
            disabled={mutation.isPending}
            onClick={() => { if (restore) mutation.mutate({ kind: restore.kind, id: restore.id, action: 'restore' }, { onSuccess: () => setRestore(null) }); }}>確認復原</Button>
          <Button variant="ghost" onClick={() => setRestore(null)}>取消</Button>
        </div>
      </Modal>
      <Modal
        isOpen={!!snapshot}
        onClose={() => setSnapshot(null)}
        title="確認復原正式行程">
        <p className="mb-4">目前正式行程會先保存為快照，再建立所選版本的新方案。確定復原？</p>
        {error && <p role="alert">復原失敗，請確認權限、引用及版本是否已更新。</p>}
        <div className="flex gap-2">
          <Button
            disabled={mutation.isPending}
            onClick={() => { if (snapshot) mutation.mutate({ kind: 'snapshot', id: snapshot, action: 'restore' }, { onSuccess: () => setSnapshot(null) }); }}>確認復原</Button>
          <Button variant="ghost" onClick={() => setSnapshot(null)}>取消</Button>
        </div>
      </Modal>
    </main>
  );
}
