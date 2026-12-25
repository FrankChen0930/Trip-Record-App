'use client';
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import BottomTabs from '@/components/BottomTabs';
import { Button } from '@/components/ui';
export function ManagementShell({ title, children }: { title: string; children: ReactNode }) {
  return <div className="mgmt min-h-screen"><header className="mgmt-header"><Link href="/members">成員名冊</Link><Link href="/manage">管理中心</Link></header><main className="mgmt-main page-content-mobile"><h1>{title}</h1>{children}</main><BottomTabs /></div>;
}
export function Loading() { return <div role="status" aria-label="載入中" className="space-y-4">{[1, 2, 3].map(n => <div key={n} className="skeleton-block h-24 rounded-xl" />)}</div>; }
export function Failure({ retry }: { retry: () => unknown }) { return <div role="alert"><p>載入失敗或沒有權限，請重試。若持續失敗，請聯絡管理員。</p><Button onClick={() => void retry()}>重試</Button></div>; }
export function Confirmation({ message, busy, onClose, onConfirm }: { message: string; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!; const previous = document.activeElement as HTMLElement | null; dialog.showModal(); return () => { dialog.close(); previous?.focus(); }; }, []);
  return <dialog ref={ref} className="mgmt-dialog mgmt" aria-labelledby="mgmt-confirm-title" aria-describedby="mgmt-confirm-message" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}><h2 id="mgmt-confirm-title">確認操作</h2><p id="mgmt-confirm-message">{message}</p><div className="mgmt-actions"><Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button><Button disabled={busy} onClick={onConfirm}>{busy ? '處理中…' : '確認'}</Button></div></dialog>;
}

// Management components share this UI entry point.
export { LegacyTriagePanel, StorageUsagePanel, MaintenanceStub, AddExistingMember } from './Operations';
