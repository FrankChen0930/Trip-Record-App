'use client';

import { isSessionChangedError } from '@/features/auth/sessionBoundary';
import QueryError from '@/components/QueryError';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useToast } from '@/components/Toast';
import type { TripMemo } from '@/lib/types';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useMemoMembers } from '@/features/memo/hooks/useMemoMembers';
import { useMemos } from '@/features/memo/hooks/useMemos';
import { useAddMemo, useUpdateMemo, useDeleteMemo } from '@/features/memo/hooks/useMemoMutations';
import { Menu, FileText, CheckSquare, Plus, Trash2, Edit2, Check, LoaderCircle, CircleAlert } from 'lucide-react';
import React from 'react';
import '@/features/management/style.css';
import { Avatar, Button, EmptyState, IconButton, PageHead } from '@/components/ui';
import { sceneFor } from '@/lib/scene';

// --- Helper to parse Markdown Links ---
function Linkifier({ text }: { text: string }) {
  // Parse [Name](URL) or raw HTTP
  const elements: React.ReactNode[] = [];
  const regex = /\[([^\]]+)\]\((https?:\/\/[^\s]+)\)|(https?:\/\/[^\s]+)/g;

  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      elements.push(<span key={lastIndex}>{text.substring(lastIndex, match.index)}</span>);
    }

    if (match[1] && match[2]) {
      // [Name](URL)
      elements.push(
        <a
          key={match.index}
          href={match[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--color-primary-strong)] hover:text-[var(--color-primary)] underline font-medium break-all">
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      // Raw URL
      elements.push(
        <a
          key={match.index}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--color-primary-strong)] hover:text-[var(--color-primary)] underline break-all">
          {match[3]}
        </a>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    elements.push(<span key={lastIndex}>{text.substring(lastIndex)}</span>);
  }

  return <p className="whitespace-pre-wrap leading-relaxed text-sm text-[var(--color-ink)]">{elements.length > 0 ? elements : text}</p>;
}

// --- Text Memo Component ---
function TextMemoCard({ memo, onUpdate, onDelete }: { memo: TripMemo; onUpdate: (id: string, updates: Partial<TripMemo>, immediate?: boolean) => void; onDelete: (id: string) => void }) {
  const [isEditing, setIsEditing] = useState(memo.content === '' && memo.title === '');
  const title = memo.title || '';
  const content = memo.content;

  const handleSave = () => {
    onUpdate(memo.id, { title, content }, true);
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <div
        className="bg-surface p-4 rounded-2xl shadow-sm border border-[var(--color-border-strong)] flex flex-col gap-3 relative group">
        <button
          aria-label="刪除備忘錄"
          onClick={() => onDelete(memo.id)}
          className="ui-icon-btn absolute top-2 right-2 text-[var(--color-ink-muted)] hover:text-[var(--color-danger-ink)] transition"><Trash2 className="w-4 h-4" /></button>
        <input

          value={title}
          onChange={e => onUpdate(memo.id, { title: e.target.value })}

          placeholder="備忘錄標題 (選填)"

          aria-label="備忘錄標題"

          className="w-[calc(100%-3rem)] text-base font-black outline-none bg-transparent placeholder-[var(--color-ink-subtle)]"
        />
        <textarea

          value={content}
          onChange={e => onUpdate(memo.id, { content: e.target.value })}

          placeholder={`內容...\n(可使用 [顯示文字](網址) 建立超連結)`}

          rows={4}

          aria-label="備忘錄內容"

          className="w-full text-base outline-none bg-transparent resize-none placeholder-[var(--color-ink-subtle)] custom-scrollbar"
        />
        <div className="flex justify-between items-center mt-2">
          <span className="text-xs text-[var(--color-ink-muted)] font-mono">支援 [文字](連結) 格式</span>
          <button
            onClick={handleSave}
            className="min-h-11 px-4 py-1.5 bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)] hover:bg-[var(--color-primary-soft-hover)] text-xs font-bold rounded-lg transition">完成</button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="bg-surface p-5 rounded-2xl shadow-sm border border-transparent hover:border-[var(--color-border-strong)] flex flex-col gap-2 relative group transition-all">
      <div className="absolute top-4 right-4 transition flex gap-2">
        <button
          aria-label="編輯備忘錄"
          onClick={() => setIsEditing(true)}
          className="ui-icon-btn"><Edit2 className="w-4 h-4" /></button>
        <button
          aria-label="刪除備忘錄"
          onClick={() => onDelete(memo.id)}
          className="ui-icon-btn text-[var(--color-ink-muted)] hover:text-[var(--color-danger-ink)] p-1"><Trash2 className="w-4 h-4" /></button>
      </div>
      {title && <h3 className="text-lg font-black text-[var(--color-ink)] pr-24">{title}</h3>}
      <div className={title ? '' : 'pt-12'}>
        <Linkifier text={content} />
      </div>
    </div>
  );
}

// --- Todo Item Component ---
function TodoItem({ memo, onUpdate, onDelete }: { memo: TripMemo; onUpdate: (id: string, updates: Partial<TripMemo>) => void; onDelete: (id: string) => void }) {
  return (
    <div
      className="flex items-start gap-3 p-2 group hover:bg-[var(--color-bg-page)] rounded-xl transition-colors">
      <button

        aria-label={`完成待辦 ${memo.content || '未命名'}`}
        aria-pressed={!!memo.is_checked}

        onClick={() => onUpdate(memo.id, { is_checked: !memo.is_checked })}

        className={`mt-0.5 flex-shrink-0 w-11 h-11 rounded-md border-2 flex items-center justify-center transition-all ${memo.is_checked ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-on-primary shadow-sm' : 'border-[var(--color-border-strong)] text-transparent hover:border-[var(--color-primary)]'}`}
      >
        <CheckSquare className="w-3.5 h-3.5" />
      </button>
      <input

        value={memo.content}

        onChange={e => onUpdate(memo.id, { content: e.target.value })}

        className={`min-w-0 min-h-11 flex-1 bg-transparent outline-none text-sm font-medium transition-all ${memo.is_checked ? 'line-through text-[var(--color-ink-muted)]' : 'text-[var(--color-ink)]'}`}

        placeholder="待辦事項..."
      />
      <button
        aria-label="刪除備忘錄"
        onClick={() => onDelete(memo.id)}
        className="ui-icon-btn text-[var(--color-ink-muted)] hover:text-[var(--color-danger-ink)] transition px-1"><Trash2 className="w-3.5 h-3.5" /></button>
    </div>
  );
}


// --- Main Page ---
export default function MemoPage() {
  const params = useParams();
  const tripId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { toast } = useToast();

  // 伺服器資料改由 feature hooks 提供
  const { data: tripInfo } = useTrip(tripId);
  const memberQuery = useMemoMembers(tripId);
  const { data: members = [] } = memberQuery;
  const memoQuery = useMemos(tripId);
  const { data: memos = [] } = memoQuery;
  const addMemo = useAddMemo(tripId);
  const updateMemo = useUpdateMemo(tripId);
  const deleteMemo = useDeleteMemo(tripId);

  const [activeTab, setActiveTab] = useState<string>('shared');
  const [isSidebarOpen, setSidebarOpen] = useState(false);

  const activeMemos = memos.filter(m => activeTab === 'shared' ? m.member_id === null : m.member_id === activeTab);
  const textMemos = activeMemos.filter(m => m.type !== 'todo');
  const todoMemos = activeMemos.filter(m => m.type === 'todo');

  const handleUpdateMemo = (id: string, updates: Partial<TripMemo>, immediate = false) => {
    updateMemo.mutate({ id, updates, immediate });
  };

  const handleAddMemo = async (type: 'text' | 'todo') => {
    const highestOrder = activeMemos.reduce((max, m) => Math.max(max, m.sort_order), 0);
    const newMemo: Partial<TripMemo> = {
      trip_id: tripId as string,
      member_id: activeTab === 'shared' ? null : activeTab,
      title: '',
      content: '',
      is_checked: false,
      type: type,
      sort_order: highestOrder + 100
    };
    try {
      await addMemo.mutateAsync(newMemo);
      if (type === 'text') toast('已建立新文字備忘錄', 'success');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('新增失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  const handleDeleteMemo = (id: string) => {
    deleteMemo.mutate(id);
  };

  if (memberQuery.error || memoQuery.error) return <QueryError
    error={memberQuery.error || memoQuery.error}
    message="備忘錄資料載入失敗，請重試"
    onRetry={() => { void memberQuery.refetch(); void memoQuery.refetch(); }} />;
  if (memberQuery.isLoading || memoQuery.isLoading) return <p role="status" className="p-6">載入備忘錄中…</p>;

  return (
    <div
      className="b2-page min-h-screen flex flex-col font-sans"
      style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setSidebarOpen(false)}
        currentPage="memo" />

      <div className="ui-page w-full">
        <PageHead
          scene={sceneFor(tripInfo?.name)}
          title="注意事項與備忘錄"
          actions={
            <IconButton
              label="開啟選單"
              className="ui-glass"
              onClick={() => setSidebarOpen(true)}><Menu aria-hidden="true" /></IconButton>
          }>{tripInfo?.name}</PageHead>
        {/* Tabs */}
        <div className="ui-chips mb-6">
          <button

            aria-label="🌟 共用筆記"
            aria-pressed={activeTab === 'shared'}
            onClick={() => setActiveTab('shared')}

            className={`px-5 py-2.5 rounded-full font-bold text-sm tracking-normal whitespace-nowrap transition-all shadow-sm ${activeTab === 'shared' ? 'bg-[var(--color-primary)] text-on-primary' : 'bg-surface text-[var(--color-ink-muted)] hover:bg-[var(--color-primary-soft)] border border-[var(--color-border-hairline)]'}`}
          >
            <FileText aria-hidden="true" className="inline h-4 w-4" /> 共用筆記
          </button>
          {members.map(m => (
            <button

              key={m.id}
              aria-pressed={activeTab === m.id}
              onClick={() => setActiveTab(m.id)}

              className={`px-5 py-2.5 rounded-full font-bold text-sm whitespace-nowrap flex items-center gap-2 transition-all shadow-sm ${activeTab === m.id ? 'bg-[var(--color-ink)] text-on-ink' : 'bg-surface text-[var(--color-ink-muted)] hover:bg-[var(--color-primary-soft)] border border-[var(--color-border-hairline)]'}`}
            >
              <Avatar
                id={m.id}
                name={m.nickname}
                size={24} />
              {m.nickname} 的清單
            </button>
          ))}
        </div>
        {/* Two Column Layout */}
        <div className="flex flex-col md:flex-row gap-8">
          {/* Left Column: Text Memos */}
          <div className="flex-1 min-w-0">
            <div className="memo-heading-row">
              <h2 className="text-xl font-black text-[var(--color-ink)] tracking-tight">文字備忘錄</h2>
              <span role="status" className="memo-save-state ui-muted">
                {updateMemo.isPending || addMemo.isPending || deleteMemo.isPending ? (
                  <><LoaderCircle aria-hidden="true" className="ui-spin" />儲存中</>
                ) : updateMemo.isError ? (
                  <><CircleAlert aria-hidden="true" />未儲存</>
                ) : <><Check aria-hidden="true" />已儲存</>}
              </span>
              <button

                onClick={() => handleAddMemo('text')}

                className="ui-btn ui-btn-primary"
              >
                <Plus className="w-4 h-4" /> 新增區塊
              </button>
            </div>

            <div className="space-y-4">
              {textMemos.length === 0 ? (
                <EmptyState
                  place="ticket"
                  title="目前沒有文字備忘錄"
                  action={<Button variant="secondary" onClick={() => handleAddMemo('text')}>新增筆記</Button>}>記下集合地點、注意事項與沿途靈感。</EmptyState>
              ) : (
                textMemos.map(memo => (
                  <TextMemoCard
                    key={memo.id}
                    memo={memo}
                    onUpdate={handleUpdateMemo}
                    onDelete={handleDeleteMemo} />
                ))
              )}
            </div>
          </div>
          {/* Right Column: Checklists */}
          <div className="w-full md:w-[320px] shrink-0">
            <div className="bg-surface rounded-xl p-6 shadow-sm border border-[var(--color-border)] sticky top-24">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-black text-[var(--color-ink)] tracking-tight flex items-center gap-2">
                  核取清單 <span
                    className="bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)] text-xs px-2 py-0.5 rounded-full">{todoMemos.filter(t => t.is_checked).length}/{todoMemos.length}</span>
                </h2>
              </div>

              <div
                className="ui-progress mb-4"
                role="progressbar"
                aria-label="清單完成進度"
                aria-valuemin={0}
                aria-valuemax={Math.max(1, todoMemos.length)}
                aria-valuenow={todoMemos.filter(t => t.is_checked).length}>
                <i
                  style={{ width: `${todoMemos.length ? todoMemos.filter(t => t.is_checked).length / todoMemos.length * 100 : 0}%` }} />
              </div>
              <div className="space-y-1 mb-6 max-h-[500px] overflow-y-auto custom-scrollbar pr-2">
                {todoMemos.length === 0 ? (
                  <p className="text-center text-sm font-bold text-[var(--color-ink-muted)] py-8">還沒有任何待辦事項</p>
                ) : (
                  todoMemos.map(memo => (
                    <TodoItem
                      key={memo.id}
                      memo={memo}
                      onUpdate={handleUpdateMemo}
                      onDelete={handleDeleteMemo} />
                  ))
                )}
              </div>

              <button

                onClick={() => handleAddMemo('todo')}

                className="w-full py-3 border-2 border-dashed border-[var(--color-border)] rounded-xl text-[var(--color-ink-muted)] font-bold text-sm flex items-center justify-center gap-2 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-strong)] hover:bg-[var(--color-primary-soft)] transition"
              >
                <Plus className="w-4 h-4" /> 加入清單
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
