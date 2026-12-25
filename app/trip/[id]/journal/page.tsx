'use client';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';

import { useEffect, useState, useMemo, useCallback, useRef, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import { useToast } from '@/components/Toast';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useJournals } from '@/features/journal/hooks/useJournals';
import { captureSessionOperation, scheduleSessionTask } from '@/features/auth/sessionBoundary';
import { useSaveJournal } from '@/features/journal/hooks/useSaveJournal';

import { getJournalDraft, setJournalDraft, clearJournalDraft } from '@/features/journal/drafts';

export default function JournalPage() {
  const params = useParams();
  const tripId = Array.isArray(params.id) ? params.id[0] : params.id;
  return <TripJournal key={tripId} tripId={tripId} />;
}

const subscribePreference = (callback: () => void) => {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
};

function TripJournal({ tripId }: { tripId: string | undefined }) {
  const destinations = useDestinations(tripId);
  const { data: tripInfo } = useTrip(tripId);
  const { data: journals = [] } = useJournals(tripId);
  const saveJournal = useSaveJournal(tripId);
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const legacyDayZero = useSyncExternalStore(subscribePreference, () => {
    try { return localStorage.getItem('trip_' + tripId + '_dayZero') === 'true'; } catch { return false; }
  }, () => false);
  const showDayZero = DESTINATIONS ? (destinations.query.data?.day_zero ?? false) : legacyDayZero;
  const [selectedDay, setActiveDay] = useState<number | null>(null);
  const activeDay = selectedDay ?? (showDayZero ? 0 : 1);
  const operation = useMemo(() => captureSessionOperation(), []);
  // The session store owns drafts; a local revision refreshes this editor.
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState<{ day: number; time: string } | null>(null);
  const recovered = tripId ? getJournalDraft(tripId, activeDay, operation) : undefined;
  const hasDraft = !!recovered;
  const journal = journals.find(j => j.day === activeDay);
  const content = recovered?.content ?? journal?.content ?? '';
  const lastSaved = hasDraft ? null : saved?.day === activeDay ? saved.time
    : journal?.updated_at ? new Date(journal.updated_at).toLocaleTimeString() : null;
  const cancelSave = useRef<(() => void) | undefined>(undefined);
  const { toast } = useToast();
  const saving = saveJournal.isPending;

  const days = useMemo(() => {
    if (!tripInfo?.start_date || !tripInfo?.end_date) return [1];
    const start = new Date(tripInfo.start_date);
    const end = new Date(tripInfo.end_date);
    const diffDays = Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return Array.from({ length: diffDays }, (_, i) => showDayZero ? i : i + 1);
  }, [tripInfo, showDayZero]);

  const getDayDate = (dayNum: number) => {
    if (!tripInfo?.start_date) return '';
    const date = new Date(`${tripInfo.start_date}T12:00:00`);
    date.setDate(date.getDate() + dayNum - (showDayZero ? 0 : 1));
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    return `${date.getMonth() + 1}/${date.getDate()} ${weekdays[date.getDay()]}`;
  };

  useEffect(() => () => cancelSave.current?.(), [tripId]);

  // 自動儲存 (debounce 1.5 秒)。寫入與快取更新交給 useSaveJournal mutation。
  const autoSave = useCallback((text: string) => {
    if (!tripId) return;
    operation.assert();
    const savedDraft = getJournalDraft(tripId, activeDay, operation);
    saveJournal.mutate(
      { day: activeDay, content: text },
      {
        onSuccess: () => {
          operation.assert();
          clearJournalDraft(tripId, activeDay, savedDraft, operation);
          setRevision(value => value + 1);
          setSaved({ day: activeDay, time: new Date().toLocaleTimeString() });
        },
        onError: () => {
          // A stale callback must never recreate content after logout/reset.
          try { operation.assert(); } catch { return; }
          toast('自動儲存失敗，草稿已保留，請返回原日重試。', 'error');
        },
      }
    );
  }, [tripId, activeDay, saveJournal, toast, operation]);

  const handleContentChange = (text: string) => {
    operation.assert();
    if (tripId) setJournalDraft(tripId, activeDay, text, operation);
    setRevision(revision + 1);
    setSaved(null);
    cancelSave.current?.();
    cancelSave.current = scheduleSessionTask(() => autoSave(text), 1500);
  };

  const selectDay = (day: number) => {
    if (day === activeDay) return;
    cancelSave.current?.();
    if (hasDraft) autoSave(content);
    setActiveDay(day);
  };

  // 計算日記已填天數
  const filledDays = journals.filter(j => j.content?.trim()).map(j => j.day);

  // 字數
  const charCount = content.length;

  return (
    <div className="min-h-screen relative font-sans overflow-x-hidden" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="journal" />

      <div className="px-4 py-4 border-b border-[var(--color-border)] flex items-center justify-between bg-surface/90 backdrop-blur-lg sticky top-0 z-30">
        <div className="flex items-center">
          <button onClick={() => setSidebarOpen(true)} className="sidebar-hamburger p-2.5 hover:bg-[var(--color-primary-soft)] rounded-xl transition-colors">☰</button>
          <h1 className="ml-4 font-bold text-lg tracking-tight">每日日記</h1>
        </div>
        <div className="flex items-center gap-2">
          {saving && <span className="text-[11px] text-[var(--color-primary-strong)] font-bold animate-pulse">儲存中...</span>}
          {!saving && lastSaved && <span className="text-[11px] text-[var(--color-ink-muted)] font-mono">已存 {lastSaved}</span>}
        </div>
      </div>

      <div className="max-w-xl mx-auto p-6 page-content-mobile">
        {/* 旅程名稱 */}
        <div className="mb-6">
          <h2 className="text-2xl font-black tracking-tight">{tripInfo?.name || '...'}</h2>
          <p className="text-xs text-[var(--color-ink-muted)] font-bold tracking-normal mt-1">Travel Journal · 旅行日誌</p>
        </div>

        {/* 日期選擇器（水平捲動） */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-4 mb-6">
          {days.map(d => {
            const hasDiary = filledDays.includes(d);
            return (
              <button
                key={d}
                onClick={() => selectDay(d)}
                className={`flex-none flex flex-col items-center px-4 py-2.5 rounded-2xl text-xs font-bold transition-all border-2 ${
                  activeDay === d
                    ? 'bg-[var(--color-ink)] text-on-ink border-[var(--color-ink)] shadow-lg'
                    : hasDiary
                    ? 'bg-[var(--color-primary-soft)] border-[var(--color-border-brand)] text-[var(--color-primary-strong)]'
                    : 'bg-surface border-[var(--color-border-hairline)] text-[var(--color-ink-muted)] hover:border-[var(--color-border-brand)]'
                }`}
              >
                <span>D{d}</span>
                <span className={`text-[11px] mt-0.5 ${activeDay === d ? 'text-on-ink' : ''}`}>{getDayDate(d)}</span>
                {hasDiary && activeDay !== d && <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent2)] mt-1" />}
              </button>
            );
          })}
        </div>

        {hasDraft && (
          <div role="status" className="mb-4 p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-primary-soft)] text-xs">
            尚有未儲存的草稿。
            <button disabled={saving} className="ml-3 font-bold text-[var(--color-primary-strong)]" onClick={() => { cancelSave.current?.(); autoSave(content); }}>重試儲存</button>
          </div>
        )}

        {/* 編輯器卡片 */}
        <div className="bg-surface rounded-xl shadow-sm border border-[var(--color-border)] overflow-hidden min-h-[400px]">
          {/* 日期標頭 */}
          <div className="px-6 pt-5 pb-3 border-b border-[var(--color-border)]">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-bold text-[var(--color-ink)]">Day {activeDay}</h3>
                <p className="text-xs text-[var(--color-ink-muted)]">{getDayDate(activeDay)}</p>
              </div>
              <span className="text-[11px] text-[var(--color-ink-muted)] font-mono">{charCount} 字</span>
            </div>
          </div>

          {/* 文字編輯器 */}
          <textarea
            className="journal-editor"
            value={content}
            onChange={e => handleContentChange(e.target.value)}
            placeholder={`寫下 Day ${activeDay} 的旅行心得...\n\n今天去了哪裡？遇到了什麼有趣的事？\n吃了什麼好吃的？有什麼感想？`}
          />
        </div>

        {/* 日記概覽 */}
        <div className="mt-8">
          <h3 className="text-xs font-bold text-[var(--color-ink-muted)] tracking-normal mb-4">日記進度</h3>
          <div className="flex gap-1.5 flex-wrap">
            {days.map(d => (
              <div
                key={d}
                onClick={() => selectDay(d)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold cursor-pointer transition-all ${
                  filledDays.includes(d)
                    ? 'bg-[var(--color-primary)] text-on-primary shadow-sm'
                    : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-hover)]'
                } ${activeDay === d ? 'ring-2 ring-[var(--color-ink)] ring-offset-2' : ''}`}
              >
                {d}
              </div>
            ))}
          </div>
          <p className="text-xs text-[var(--color-ink-muted)] mt-3">{filledDays.length} / {days.length} 天已寫日記</p>
        </div>
      </div>

      <BottomTabs />
    </div>
  );
}
