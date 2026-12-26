'use client';

import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { Button, Disclosure, IconButton, Notice } from '@/components/ui';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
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
    <div className="space-y-5">
      <ol className="ui-segment" aria-label="試算表匯入進度">
        {['選檔案', '預覽', '匯入'].map((label, index) => <li
          key={label}
          aria-current={(step === 'upload' ? 0 : step === 'preview' ? 1 : 2) === index ? 'step' : undefined}
          className="flex-1 min-h-11 flex items-center justify-center gap-2 text-sm font-bold">
          <span className="ui-num">{index + 1}</span>
          {label}
        </li>)}
      </ol>
      {step === 'upload' && <>
        <div
          className="ui-empty rounded-2xl border-2 border-dashed border-[var(--color-border-brand)] bg-[var(--color-primary-soft)]">
          <span className="ui-bubble"><FileSpreadsheet aria-hidden="true" /></span>
          <h3>匯入試算表行程</h3>
          <p>支援 .xlsx, .xls, .csv</p>
          <label htmlFor="spreadsheet-file" className="ui-btn ui-btn-primary relative">
            <Upload aria-hidden="true" className="h-5 w-5" />選擇檔案
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileSelect}
              className="absolute inset-0 w-full opacity-0 cursor-pointer"
              id="spreadsheet-file" />
          </label>
        </div>
        <Disclosure summary="支援兩種格式">
          <div className="space-y-4 text-sm">
            <div>
              <h4 className="font-bold">橫向格式（推薦）</h4>
              <p className="ui-muted">每天佔 3 欄（時間、行程、備註），天數從左到右排列。</p>
            </div>
            <div>
              <h4 className="font-bold">縱向格式</h4>
              <p className="ui-muted">每行一筆行程，欄位有天數、時間、地點等。</p>
            </div>
          </div>
        </Disclosure>
      </>}
      {step === 'preview' && <>
        <div className="ui-section-head">
          <div>
            <h3 className="font-bold text-lg">預覽匯入內容</h3>
            <p className="ui-muted break-all">{file?.name} · {parsedRows.length} 筆 · {detectedFormat === 'horizontal' ? '橫向格式' : '縱向格式'}</p>
          </div>
          <Button variant="ghost" onClick={() => { setStep('upload'); setFile(null); setParsedRows([]); }}>重選</Button>
        </div>
        <Notice>尚未寫入。先移除不需要的行程，再確認匯入。</Notice>
        <div className="max-h-[400px] overflow-y-auto space-y-4">
          {Object.entries(dayGroups).sort(([a], [b]) => Number(a) - Number(b)).map(([day, items]) => <section key={day}>
            <h4 className="font-bold mb-2">第 {day} 天 · {items.length} 筆</h4>
            <div className="space-y-2">{items.map(item => <div key={item._index} className="flex items-center gap-3 rounded-2xl bg-[var(--color-surface-muted)] p-3">
              <span className="ui-num text-sm text-[var(--color-ink-muted)]">{item.start_time || '--:--'}</span>
              <div className="min-w-0 flex-1">
                <strong className="break-words">{item.location}</strong>
                {item.note && <p className="ui-muted break-words">{item.note}</p>}</div>
              <IconButton
                label={`移除 ${item.location}`}
                danger
                onClick={() => removeRow(item._index)}><X aria-hidden="true" /></IconButton>
            </div>)}</div>
          </section>)}
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button onClick={handleImport} disabled={parsedRows.length === 0}>確認匯入 {parsedRows.length} 筆</Button>
        </div>
      </>}
      {step === 'importing' && <div role="status" className="ui-empty">
        <span className="ui-bubble"><FileSpreadsheet aria-hidden="true" /></span>
        <h3>正在匯入行程...</h3>
        <p>{parsedRows.length} 筆資料寫入中</p>
      </div>}
    </div>
  );
}
