'use client';

import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/components/Toast';
import type { Trip } from '@/lib/types';

import { detectFormat, parseHorizontal, parseVertical, type ParsedRow, type SheetCell } from '@/features/itinerary/spreadsheet';

interface SpreadsheetImportProps {
  tripId: string;
  tripInfo: Trip | null;
  onImportComplete: () => void;
  onClose: () => void;
}

export default function SpreadsheetImport({ tripId, onImportComplete, onClose }: SpreadsheetImportProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [step, setStep] = useState<'upload' | 'preview' | 'importing'>('upload');
  const [detectedFormat, setDetectedFormat] = useState<'horizontal' | 'vertical' | null>(null);
  const { toast } = useToast();

  // ===== 主要處理流程 =====
  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const operation = captureSessionOperation();
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);

    try {
      const XLSX = await operation.run(() => import('xlsx'));
      const buffer = await operation.run(() => selected.arrayBuffer());
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawData = XLSX.utils.sheet_to_json<SheetCell[]>(sheet, { header: 1, defval: '' });

      if (rawData.length < 2) {
        toast('檔案內容太少', 'warning');
        return;
      }

      const format = detectFormat(rawData as SheetCell[][]);
      setDetectedFormat(format);

      const rows = format === 'horizontal'
        ? parseHorizontal(rawData as SheetCell[][])
        : parseVertical(rawData as SheetCell[][]);

      if (rows.length === 0) {
        toast('未能解析出行程資料，試試手動檢查表格格式', 'warning');
        return;
      }

      setParsedRows(rows);
      setStep('preview');
      toast(`解析成功：${rows.length} 筆行程（${format === 'horizontal' ? '橫向' : '縱向'}格式）`, 'success');
    } catch (error: unknown) {
      if (isSessionChangedError(error)) return;
      toast('檔案解析失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  }, [toast]);

  const handleImport = async () => {
    const operation = captureSessionOperation();
    setStep('importing');
    try {
      const payload = parsedRows.map(row => ({
        trip_id: tripId,
        day: row.day,
        start_time: row.start_time || '08:00:00',
        end_time: row.end_time || null,
        location: row.location,
        transport_type: row.transport_type,
        item_type: row.item_type,
        note: row.note || null,
        map_url: row.map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(row.location)}`,
      }));

      const { error } = await operation.run(() => supabase.from('trip_itinerary').insert(payload));
      if (error) throw error;

      toast(`成功匯入 ${parsedRows.length} 筆行程！`, 'success');
      onImportComplete();
      onClose();
    } catch (error: unknown) {
      if (isSessionChangedError(error)) return;
      toast('匯入失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
      setStep('preview');
    }
  };

  // 手動刪除某一筆
  const removeRow = (index: number) => {
    setParsedRows(prev => prev.filter((_, i) => i !== index));
  };

  const dayGroups = parsedRows.reduce<Record<number, (ParsedRow & { _index: number })[]>>((acc, row, i) => {
    if (!acc[row.day]) acc[row.day] = [];
    acc[row.day].push({ ...row, _index: i });
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {step === 'upload' && (
        <div className="text-center">
          <div className="mb-6">
            <span className="text-5xl block mb-4">📊</span>
            <h3 className="font-bold text-lg mb-1">匯入試算表行程</h3>
            <p className="text-xs text-[var(--color-ink-muted)]">支援 .xlsx, .xls, .csv</p>
          </div>

          <div className="bg-[var(--color-surface-muted)] rounded-2xl p-5 mb-6 text-left">
            <p className="text-xs font-bold text-[var(--color-ink-muted)] tracking-normal mb-3">支援兩種格式</p>
            <div className="space-y-3">
              <div className="bg-surface p-3 rounded-xl border border-[var(--color-border)]">
                <p className="text-xs font-bold mb-1">📐 橫向格式（推薦）</p>
                <p className="text-xs text-[var(--color-ink-muted)]">每天佔 3 欄（時間、行程、備註），天數從左到右排列</p>
                <div className="flex gap-1 mt-2">
                  <span className="text-[11px] bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)] px-2 py-0.5 rounded">第一天|時間|行程|備註</span>
                  <span className="text-[11px] bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)] px-2 py-0.5 rounded">第二天|時間|行程|備註</span>
                </div>
              </div>
              <div className="bg-surface p-3 rounded-xl border border-[var(--color-border)]">
                <p className="text-xs font-bold mb-1">📋 縱向格式</p>
                <p className="text-xs text-[var(--color-ink-muted)]">每行一筆行程，欄位有天數、時間、地點等</p>
              </div>
            </div>
          </div>

          <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileSelect} className="hidden" id="spreadsheet-file" />
          <label htmlFor="spreadsheet-file" className="w-full bg-[var(--color-primary)] text-on-primary py-4 rounded-xl font-bold text-sm cursor-pointer inline-block hover:bg-[var(--color-primary-strong)] active:scale-[0.98] transition-all shadow-lg">
            選擇檔案
          </label>
        </div>
      )}

      {step === 'preview' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-bold">預覽匯入內容</h3>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {file?.name} · {parsedRows.length} 筆 · {detectedFormat === 'horizontal' ? '橫向格式' : '縱向格式'}
              </p>
            </div>
            <button onClick={() => { setStep('upload'); setFile(null); setParsedRows([]); }} className="text-xs text-[var(--color-primary-strong)] font-bold">重選</button>
          </div>

          <div className="bg-amber-50 rounded-xl p-3 mb-4 border border-amber-100">
            <p className="text-xs text-amber-700 font-bold">💡 可以點 ✕ 移除不要的行程，再確認匯入</p>
          </div>

          <div className="max-h-[400px] overflow-y-auto space-y-4 pr-1">
            {Object.entries(dayGroups).sort(([a], [b]) => Number(a) - Number(b)).map(([day, items]) => (
              <div key={day}>
                <div className="text-xs font-bold text-[var(--color-ink-muted)] tracking-normal mb-2 sticky top-0 bg-surface py-1 z-10">Day {day} · {items.length} 筆</div>
                <div className="space-y-1">
                  {items.map((item) => (
                    <div key={item._index} className="flex items-center gap-2 bg-[var(--color-surface-muted)] p-3 rounded-xl text-xs group">
                      <span className="font-mono text-[var(--color-ink-muted)] w-12 shrink-0">{item.start_time || '--:--'}</span>
                      <span className="font-bold text-[var(--color-ink)] flex-1 truncate">{item.location}</span>
                      {item.note && <span className="text-[11px] text-[var(--color-ink-muted)] max-w-[80px] truncate">{item.note}</span>}
                      <span className="text-[11px] text-[var(--color-ink-muted)] shrink-0">{item.transport_type}</span>
                      <button onClick={() => removeRow(item._index)} className="text-[var(--color-ink-muted)] hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all shrink-0">✕</button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-3 mt-6">
            <button onClick={onClose} className="flex-1 py-4 bg-[var(--color-surface-muted)] rounded-2xl font-bold hover:bg-[var(--color-surface-hover)] transition-colors">取消</button>
            <button onClick={handleImport} disabled={parsedRows.length === 0} className="flex-1 py-4 bg-[var(--color-primary)] text-on-primary rounded-xl font-bold shadow-lg active:scale-95 transition-all hover:bg-[var(--color-primary-strong)] disabled:opacity-30">
              確認匯入 {parsedRows.length} 筆
            </button>
          </div>
        </div>
      )}

      {step === 'importing' && (
        <div className="text-center py-12">
          <span className="text-5xl block mb-4 animate-bounce">📊</span>
          <p className="font-bold text-[var(--color-ink-muted)] animate-pulse">正在匯入行程...</p>
          <p className="text-xs text-[var(--color-ink-muted)] mt-2">{parsedRows.length} 筆資料寫入中</p>
        </div>
      )}
    </div>
  );
}
