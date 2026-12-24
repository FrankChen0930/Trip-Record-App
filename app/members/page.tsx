'use client';

import { confirmInSession, isSessionChangedError } from '@/features/auth/sessionBoundary';
import QueryError from '@/components/QueryError';
import { ManagementEntry } from '@/features/management/Entry';
import { membershipEnabled } from '@/features/management/hooks';
import '@/features/management/style.css';

import { useState } from 'react';
import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { MemberSkeleton } from '@/components/Skeleton';
import { useMembers } from '@/features/members/hooks/useMembers';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useVisibleMembers } from '@/features/members/hooks/useVisibleMembers';
import { useAddMember, useDeleteMember } from '@/features/members/hooks/useMemberMutations';
import { useGroups } from '@/features/groups/hooks/useGroups';

export default function MembersPage() {
  // 伺服器資料改由 feature hooks（TanStack Query）提供
  // 名冊遵守 session 成員所屬群組範圍。
  const { isLoading: loading } = useMembers();
  const { visible: visibleMembers, isAdmin, error: rosterError, isLoading: rosterLoading } = useVisibleMembers();
  const { data: groups = [] } = useGroups();
  const addMember = useAddMember();
  const deleteMember = useDeleteMember();

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isAddModalOpen, setAddModalOpen] = useState(false);

  const { myId, me: currentUser } = useCurrentMember();

  const [newRealName, setNewRealName] = useState('');
  const [newNickname, setNewNickname] = useState('');
  const [newGroupIds, setNewGroupIds] = useState<string[]>([]);

  const { toast } = useToast();
  const { confirm } = useConfirm();

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRealName || !newNickname) { toast('請填寫完整資訊', 'warning'); return; }
    try {
      await addMember.mutateAsync({ real_name: newRealName, nickname: newNickname, groupIds: newGroupIds });
      setAddModalOpen(false);
      setNewRealName(''); setNewNickname(''); setNewGroupIds([]);
      toast('新成員已加入團隊！', 'success');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('新增失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  const handleDelete = async (id: string, name: string) => {
    const ok = await confirmInSession(() => confirm({
      message: `確定要刪除「${name}」的成員紀錄嗎？`,
      confirmText: '刪除',
      danger: true
    }));
    if (!ok) return;
    try {
      await deleteMember.mutateAsync(id);
      toast(`${name} 已從名冊移除`, 'info');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('刪除失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };


  return (
    <div className="min-h-screen relative font-sans" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      {rosterError ? <QueryError error={rosterError} message="成員名冊載入失敗，請重新整理後再試。" /> : rosterLoading ? <p role="status">載入成員名冊中…</p> : null}
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="members" />

      {/* 頂部導航 */}
      <div className="px-4 py-4 border-b border-[var(--color-border-hairline)] flex items-center bg-surface/90 backdrop-blur-lg sticky top-0 z-30">
        <button onClick={() => setSidebarOpen(true)} className="p-2.5 hover:bg-[var(--color-primary-soft)] rounded-xl transition-colors">☰</button>
        <h1 className="ml-4 font-bold text-lg tracking-tight">成員名冊</h1>
      </div>

      <div className="max-w-xl mx-auto p-6 space-y-8">

        {/* 身分登入區 */}
          <div className="flex justify-between items-end bg-surface p-6 rounded-xl shadow-sm border border-[var(--color-border-hairline)]">
            <div>
              <p className="text-xs text-[var(--color-primary-strong)] font-bold uppercase tracking-widest mb-1">✓ Authenticated</p>
              <h2 className="text-2xl font-black">{currentUser?.nickname}</h2>
              <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{currentUser?.real_name}</p>
            </div>
          </div>

        {/* 成員列表 */}
        <div className="relative">
          <div className="absolute left-2 top-0 bottom-0 w-[1px] bg-[var(--color-border)] z-0" />

          {rosterError ? null : loading || rosterLoading ? <MemberSkeleton /> : (
            <div className="space-y-6">
              {visibleMembers.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state-icon">👤</div>
                  <h3 className="text-lg font-bold mb-2" style={{ color: 'var(--color-ink-muted)' }}>{myId ? '你的身分組還沒有其他成員' : '請先驗證身分'}</h3>
                  <p className="text-sm" style={{ color: 'var(--color-ink-muted)', opacity: 0.7 }}>{myId ? '名冊只會顯示與你同身分組的夥伴' : '請使用已授權的 Google 帳號登入'}</p>
                </div>
              ) : visibleMembers.map((m) => (
                <div key={m.id} className="relative pl-10 group">
                  <div className={`absolute left-0 top-6 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-[3px] border-[var(--color-bg-page)] z-10 transition-all duration-300 group-hover:scale-125 ${m.id === myId ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-ink)]'}`} />

                  <div className="bg-surface border border-[var(--color-border-hairline)] p-5 rounded-xl shadow-sm hover:shadow-md hover:border-[var(--color-border-strong)] transition-all card-hover flex justify-between items-center">
                    <div className="grid grid-cols-2 gap-6">
                      <div>
                        <p className="text-xs text-[var(--color-ink-muted)] font-bold mb-1">暱稱</p>
                        <p className="font-bold text-[var(--color-ink)]">{m.nickname}</p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--color-ink-muted)] font-bold mb-1">姓名</p>
                        <p className="text-[var(--color-ink-muted)] text-sm">{m.real_name}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {m.role === 'admin' && <span className="text-[11px] font-bold text-amber-600 bg-amber-50 px-2.5 py-1 rounded-lg">管理員</span>}
                      {m.id === myId && <span className="text-[11px] font-bold text-[var(--color-primary-strong)] bg-[var(--color-primary-soft)] px-2.5 py-1 rounded-lg">是我</span>}
                      {/* 刪除限管理員；鈕常駐（行動裝置沒有 hover） */}
                      {isAdmin && !membershipEnabled && m.id !== myId && (
                        <button onClick={() => handleDelete(m.id, m.nickname)} className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--color-ink-subtle)] hover:text-red-400 hover:bg-red-50 transition-all">✕</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 新增成員限管理員（p9） */}
        {isAdmin && !membershipEnabled && (
          <button
            onClick={() => setAddModalOpen(true)}
            className="w-full border-2 border-dashed border-[var(--color-border-strong)] py-4 rounded-xl text-sm text-[var(--color-ink-muted)] hover:bg-[var(--color-primary-soft)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-strong)] transition-all font-medium"
          >
            + 新增成員
          </button>
        )}
      </div>

      {/* 新增成員 Modal */}
      <Modal isOpen={isAddModalOpen} onClose={() => setAddModalOpen(false)} title="新增夥伴紀錄">
        <form onSubmit={handleAddMember}>
          <div className="space-y-5">
            <div>
              <label className="text-xs font-bold text-[var(--color-ink-muted)] block mb-2">真實姓名</label>
              <input value={newRealName} onChange={e => setNewRealName(e.target.value)} className="w-full border-none bg-[var(--color-bg-page)] p-4 rounded-xl outline-none focus:ring-2 focus:ring-[var(--color-primary)] transition-all" placeholder="輸入姓名" />
            </div>
            <div>
              <label className="text-xs font-bold text-[var(--color-ink-muted)] block mb-2">顯示暱稱</label>
              <input value={newNickname} onChange={e => setNewNickname(e.target.value)} className="w-full border-none bg-[var(--color-bg-page)] p-4 rounded-xl outline-none focus:ring-2 focus:ring-[var(--color-primary)] transition-all" placeholder="輸入暱稱" />
            </div>
            {groups.length > 0 && (
              <div>
                <label className="text-xs font-bold text-[var(--color-ink-muted)] block mb-2">加入身分組（可複選）</label>
                <div className="flex flex-wrap gap-2">
                  {groups.map(g => {
                    const selected = newGroupIds.includes(g.id);
                    return (
                      <button
                        key={g.id} type="button"
                        onClick={() => setNewGroupIds(prev => selected ? prev.filter(id => id !== g.id) : [...prev, g.id])}
                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all ${selected ? 'text-white shadow-md scale-105' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-hover)]'}`}
                        style={selected ? { backgroundColor: g.color } : {}}
                      >
                        {g.icon} {g.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="flex gap-3 mt-10">
            <button type="button" onClick={() => setAddModalOpen(false)} className="flex-1 py-4 bg-[var(--color-surface-muted)] text-[var(--color-ink)] rounded-xl font-bold hover:bg-[var(--color-surface-hover)] transition-colors">取消</button>
            <button type="submit" className="flex-1 py-4 bg-[var(--color-primary)] text-on-primary rounded-xl font-bold active:scale-95 transition-all hover:bg-[var(--color-primary-strong)]">建立檔案</button>
          </div>
        </form>
      </Modal>

      {membershipEnabled && <div className="max-w-xl mx-auto px-6 pb-28"><ManagementEntry /></div>}
      <BottomTabs />
    </div>
  );
}
