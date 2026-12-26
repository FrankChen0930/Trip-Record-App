'use client';
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import BottomTabs from '@/components/BottomTabs';
import { PageHead } from '@/components/ui';
import QueryError from '@/components/QueryError';
import { Button } from '@/components/ui';
export function ManagementShell({ title, children, backHref }: { title: string; children: ReactNode; backHref?: string }) {
  return (
    <div className="mgmt min-h-screen">
      <main className="mgmt-main page-content-mobile">
        <PageHead
          scene="coast"
          title={title}
          actions={backHref ? <Link className="ui-glass" href={backHref}>← 返回旅程</Link> : <nav className="ui-actions" aria-label="管理導覽">
            <Link className="ui-glass" href="/members">成員名冊</Link>
            <Link className="ui-glass" href="/manage">管理中心</Link>
          </nav>}>
          旅伴、邀請與旅行的大小事。
        </PageHead>
        {children}
      </main>
      <BottomTabs />
    </div>
  );
}
export function Loading() {
  return <div
    role="status"
    aria-label="載入中"
    className="space-y-4">{[1, 2, 3].map(n => <div key={n} className="skeleton-block h-24 rounded-xl" />)}</div>;
}
export function Failure({ retry }: { retry: () => unknown }) {
  return <QueryError message="載入失敗或沒有權限，請重試。若持續失敗，請聯絡管理員。" onRetry={() => void retry()} />;
}

export function Confirmation({ message, busy, onClose, onConfirm }: { message: string; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!; const previous = document.activeElement as HTMLElement | null; dialog.showModal(); return () => { dialog.close(); previous?.focus(); }; }, []);
  return <dialog
    ref={ref}
    className="mgmt-dialog mgmt"
    aria-labelledby="mgmt-confirm-title"
    aria-describedby="mgmt-confirm-message"
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}><h2 id="mgmt-confirm-title">確認操作</h2><p id="mgmt-confirm-message">{message}</p><div className="mgmt-actions">
      <Button
        variant="secondary"
        disabled={busy}
        onClick={onClose}>取消</Button>
      <Button disabled={busy} onClick={onConfirm}>{busy ? '處理中…' : '確認'}</Button>
    </div></dialog>;
}

// Management components share this UI entry point.
export { LegacyTriagePanel, StorageUsagePanel, MaintenanceStub, AddExistingMember } from './Operations';
