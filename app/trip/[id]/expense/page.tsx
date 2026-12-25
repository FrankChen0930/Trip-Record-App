'use client';
import DestinationPanel from '@/features/destinations/DestinationPanel';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import {useRecordState} from '@/features/records/hooks';

import { confirmInSession, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useCoverUrl } from '@/features/trips/hooks/useCoverUrl';
import QueryError from '@/components/QueryError';
import { membershipEnabled } from '@/features/management/hooks';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { ExpenseSkeleton } from '@/components/Skeleton';
import type { Expense } from '@/lib/types';
import { Menu, DollarSign, Trash2, Edit2, Copy, Receipt } from 'lucide-react';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { useExpenses } from '@/features/expenses/hooks/useExpenses';
import { useSaveExpense, useDeleteExpense, useSettleDebt } from '@/features/expenses/hooks/useExpenseMutations';
import { computeBalances, getTransactions } from '@/features/expenses/settle';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import { currencyExponents, fromDecimal } from '@/lib/domain/money';
import type { Currency } from '@/lib/domain/money';
import type { BudgetCategory } from '@/lib/domain/budget';
import { categoryLabels, currencyCode, decimal, expenseMoney, kindLabels } from '@/features/expenses/currency';
import { amountStep, expensePayload, parseExpenseAmount, type ExpenseInput } from '@/features/expenses/payload';
import { useCurrencySettings } from '@/features/expenses/hooks/useCurrencySettings';
import CurrencyPanel, { ConvertedAmount } from '@/features/expenses/CurrencyPanel';

function subscribeMotion(callback: () => void) {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}
const reducedMotionSnapshot = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function TripExpensePage() {
  const reducedMotion = useSyncExternalStore(subscribeMotion, reducedMotionSnapshot, () => true);
  const params = useParams();
  const tripId = Array.isArray(params.id) ? params.id[0] : params.id;
  const destinations = useDestinations(tripId);

  // 伺服器資料改由 feature hooks 提供（useExpenses 內含 Realtime 訂閱）
  const { data: tripInfo } = useTrip(tripId);
  const coverUrl = useCoverUrl(tripInfo?.cover_url);
  // p9：成員名單限定為旅程所屬身分組（代墊人/分攤對象不再列出全站成員）
  const memberQuery = useTripMembers(tripId);
  const { data: members, error: rosterError, isLoading: rosterLoading } = memberQuery;
  const expensesQuery = useExpenses(tripId);
  const { data: expenses = [], isLoading: loading } = expensesQuery;
  const saveExpense = useSaveExpense(tripId);
  const currencySettings = useCurrencySettings(tripId);
  const [currency, setCurrency] = useState<Currency>('TWD');
  const [kind, setKind] = useState<NonNullable<Expense['kind']>>('actual');
  const [category, setCategory] = useState<BudgetCategory>('other');
  const [customLabel, setCustomLabel] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const baseCurrency = MULTI_CURRENCY ? (tripInfo?.base_currency ?? 'TWD') : 'TWD';
  const stableMemberIds = membershipEnabled || MULTI_CURRENCY;
  const memberKey = (m: { id: string; nickname: string }) => stableMemberIds ? m.id : m.nickname;
  const memberName = (key: string) => members.find(m => m.id === key)?.nickname ?? key;
  const resolveKey = (key: string) => members.find(m => m.id === key)?.id ?? (members.filter(m => m.nickname === key).length === 1 ? members.find(m => m.nickname === key)!.id : key);
  const shownExpenses = MULTI_CURRENCY && kindFilter !== 'all' ? expenses.filter(e => (e.kind ?? 'actual') === kindFilter && !e.is_transfer) : expenses;
  const deleteExpense = useDeleteExpense(tripId);
  const settleDebt = useSettleDebt(tripId);

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isFormOpen, setFormOpen] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const { toast } = useToast();
  const { confirm } = useConfirm();

  // 表單狀態
  const [editingId, setEditingId] = useState<string | null>(null);
  const [item, setItem] = useState('');
  const [amount, setAmount] = useState('');
  const [payerDraft, setPayer] = useState<string | null>(null);
  const payer = payerDraft ?? (members[0] ? memberKey(members[0]) : '');
  const [friendsDraft, setSelectedFriends] = useState<string[] | null>(null);
  const selectedFriends = friendsDraft ?? members.map(memberKey);
  const [splitType, setSplitType] = useState<'equal' | 'custom'>('equal');
  const [splitDetails, setSplitDetails] = useState<Record<string, string>>({});
  const { myId, isAdmin } = useCurrentMember();
  const {expenseLocked}=useRecordState(tripId);
  const canEditCurrency = !expenseLocked && (isAdmin || members.some(m => m.id === myId));
  const [ledgerDraft, setSelectedLedgerMember] = useState<string | null>(null);
  const selectedLedgerMember = ledgerDraft ?? (members.find(m => m.id === myId) ? memberKey(members.find(m => m.id === myId)!) : '');

  // 捲動視差
  useEffect(() => {
    const handleScroll = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleEditClick = (exp: Expense) => {
    setEditingId(exp.id);
    setItem(exp.item_name);
    setAmount(MULTI_CURRENCY ? decimal(expenseMoney(exp)) : exp.amount.toString());
    if (MULTI_CURRENCY) { setCurrency(currencyCode(exp.currency ?? 'TWD')); setKind(exp.kind ?? 'actual'); setCategory(exp.category ?? 'other'); setCustomLabel(exp.custom_label ?? ''); }
    setPayer(stableMemberIds ? resolveKey(exp.payer) : exp.payer);
    setSelectedFriends(stableMemberIds ? exp.participants.map(resolveKey) : exp.participants);
    setSplitType(exp.split_type || 'equal');
    
    const parsedDetails: Record<string, string> = {};
    if (exp.split_details) {
      Object.entries(exp.split_details).forEach(([key, val]) => {
        parsedDetails[stableMemberIds ? resolveKey(key) : key] = String(val);
      });
    }
    setSplitDetails(parsedDetails);
    setFormOpen(true);
  };

  const handleCopyClick = (exp: Expense) => {
    setEditingId(null);
    setItem(exp.item_name);
    setAmount(MULTI_CURRENCY ? decimal(expenseMoney(exp)) : exp.amount.toString());
    if (MULTI_CURRENCY) { setCurrency(currencyCode(exp.currency ?? 'TWD')); setKind(exp.kind ?? 'actual'); setCategory(exp.category ?? 'other'); setCustomLabel(exp.custom_label ?? ''); }
    setPayer(stableMemberIds ? resolveKey(exp.payer) : exp.payer);
    setSelectedFriends(stableMemberIds ? exp.participants.map(resolveKey) : exp.participants);
    setSplitType(exp.split_type || 'equal');
    
    const parsedDetails: Record<string, string> = {};
    if (exp.split_details) {
      Object.entries(exp.split_details).forEach(([key, val]) => {
        parsedDetails[stableMemberIds ? resolveKey(key) : key] = String(val);
      });
    }
    setSplitDetails(parsedDetails);
    setFormOpen(true);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !amount || selectedFriends.length === 0) { toast('請填寫完整資訊', 'warning'); return; }

    const numAmount = parseFloat(amount);
    if (MULTI_CURRENCY) {
      try { parseExpenseAmount(amount, currency); } catch { toast('金額小數位不符合幣別', 'warning'); return; }
      if (!canEditCurrency || !Number.isFinite(numAmount) || numAmount < 0) { toast('請填寫有效金額', 'warning'); return; }
    }
    
    const finalSplitDetails: Record<string, number> = {};
    if (splitType === 'custom') {
      let customSum = 0;
      for (const friend of selectedFriends) {
        let friendAmt: number;
        try { friendAmt = MULTI_CURRENCY ? parseExpenseAmount(splitDetails[friend] || '0', currency) : parseFloat(splitDetails[friend] || '0'); }
        catch (error) { toast((error as Error).message, 'warning'); return; }
        finalSplitDetails[friend] = friendAmt;
        customSum += friendAmt;
      }
      if (!MULTI_CURRENCY && Math.abs(customSum - numAmount) > 1) {
        toast(`自訂加總 (${customSum.toFixed(1)}) 不等於總額 (${numAmount})`, 'warning'); 
        return;
      }
    }

    const payload: ExpenseInput = {
      item_name: item,
      amount: numAmount,
      payer,
      participants: selectedFriends,
      split_type: splitType,
      split_details: splitType === 'custom' ? finalSplitDetails : null,
      trip_id: tripId
    };

    try {
      if (MULTI_CURRENCY) {
        const previous = expenses.find(e => e.id === editingId);
        const snapshot = previous?.currency === currency && previous.fx_rate_to_base != null ? { rate_to_base: previous.fx_rate_to_base, recorded_at: previous.fx_recorded_at } : currencySettings.rates.data?.find(r => r.currency === currency);
        Object.assign(payload, { currency, kind, category, custom_label: category === 'custom' ? customLabel.trim() : '', fx_rate_to_base: currency === baseCurrency ? null : snapshot?.rate_to_base ?? null, fx_recorded_at: snapshot?.recorded_at ?? null });
        if (category === 'custom' && !customLabel.trim()) throw new Error('請填寫自訂分類名稱');
        expensePayload(payload, true);
      }
      await saveExpense.mutateAsync({ id: editingId, payload });
      if (MULTI_CURRENCY && !DESTINATIONS) localStorage.setItem(`trip-currency:${tripId}`, currency);
      toast(editingId ? '支出已更新' : '支出已記錄', 'success');
      setItem(''); setAmount(''); setFormOpen(false); setEditingId(null); setSplitDetails({});
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('儲存失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirmInSession(() => confirm({ message: '確定要刪除這筆支出嗎？', confirmText: '刪除', danger: true }));
    if (!ok) return;
    try {
      await deleteExpense.mutateAsync(id);
      toast('支出已刪除', 'info');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('刪除失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  const handleSettleDebt = async (debtor: string, creditor: string, amount: number, currency: Currency = 'TWD') => {
    const ok = await confirmInSession(() => confirm({ message: `確定記錄 ${memberName(debtor)} 償還 ${memberName(creditor)} ${MULTI_CURRENCY ? currency + ' ' + amount : '$' + amount.toFixed(0)} 嗎？`, confirmText: '確清帳', danger: false }));
    if (!ok) return;
    try {
      await settleDebt.mutateAsync({ debtor, creditor, amount, currency });
      toast('清帳紀錄已新增', 'success');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('清帳失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  // 餘額與最佳結清路徑（純函式，已抽到 features/expenses/settle.ts）
  let balances: Record<string, number> = {};
  let balanceError = '';
  if (!MULTI_CURRENCY && !rosterLoading) {
    try { balances = computeBalances(members, expenses, membershipEnabled); }
    catch (error) { balanceError = error instanceof Error ? error.message : '帳務成員關聯待確認。'; }
  }
  const transactions = getTransactions(balances);
  const totalExpenses = (MULTI_CURRENCY ? [] : expenses).reduce((acc, e) => acc + (e.is_transfer ? 0 : (typeof e.amount === 'number' ? e.amount : parseFloat(String(e.amount)))), 0);

  // 支出分類 (簡單圓餅圖)
  const categoryMap = (() => {
    const cat: Record<string, number> = {};
    (MULTI_CURRENCY ? [] : expenses).forEach(e => {
      if (e.is_transfer) return;
      const key = memberName(e.payer);
      cat[key] = (cat[key] || 0) + (typeof e.amount === 'number' ? e.amount : parseFloat(String(e.amount)));
    });
    return cat;
  })();

  const pieColors = ['var(--color-primary)', 'var(--color-accent2)', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];

  // 視覺參數
  const headerHeight = 280;
  const opacity = reducedMotion ? 1 : Math.max(0, 1 - scrollY / headerHeight);

  if (rosterError || expensesQuery.error) return <QueryError error={rosterError || expensesQuery.error} message={rosterError ? "成員名冊載入失敗，請重新整理後再試。" : "帳務資料載入失敗，請重試"} onRetry={() => { void memberQuery.refetch(); void expensesQuery.refetch(); }} />;

  if (MULTI_CURRENCY && (!Object.hasOwn(currencyExponents, baseCurrency) || expenses.some(e => !Object.hasOwn(currencyExponents, e.currency ?? 'TWD')))) return <p role="alert" className="p-4">尚未支援此帳本幣別，請先確認幣別設定，結算暫停。</p>;

  if (rosterLoading) return <p role="status" className="p-4">載入成員名冊中…</p>;

  return (
    <div className="min-h-screen relative motion-reduce:[&_*]:transition-none" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="expense" />

      {expenseLocked&&<p role="status" className="relative z-10 p-4">旅程帳務已鎖定或狀態尚未確認，僅供回顧。</p>}
      {/* 沉浸式封面背景 */}
      <div className="fixed top-0 left-0 w-full z-0 h-[280px] overflow-hidden bg-[var(--color-photo-base)]">
        <img
          alt=""
          src={coverUrl || "/default-trip-cover.svg"}
          className="w-full h-full object-cover"
          style={{ opacity, transform: reducedMotion ? undefined : `scale(${1 + scrollY * 0.001})` }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--color-bg-page)] via-transparent to-black/50" />
        <div className="absolute bottom-16 left-6 text-white" style={{ opacity }}>
          <h1 className="text-3xl font-black drop-shadow-lg tracking-tight">{tripInfo?.name}</h1>
          <p className="text-xs lg:text-[15px] font-bold tracking-normal mt-1">Settlement Archive / 帳目檔案</p>
        </div>
      </div>

      {/* 頂部導航 */}
      <div className={`p-4 flex items-center sticky top-0 z-50 transition-all duration-300 ${scrollY > 100 ? 'bg-surface/90 backdrop-blur-lg shadow-sm' : 'bg-transparent'}`}>
        <button onClick={() => setSidebarOpen(true)} className={`p-2.5 rounded-xl transition-all ${scrollY > 100 ? 'text-[var(--color-ink)] hover:bg-[var(--color-primary-soft)]' : 'text-white glass-dark'}`}>
          <Menu className="h-5 w-5" />
        </button>
        <h1 className={`ml-4 font-bold text-sm lg:text-base transition-all ${scrollY > 100 ? 'opacity-100 text-[var(--color-primary-strong)]' : 'opacity-0'}`}>
          {tripInfo?.name} - 支出結算
        </h1>
      </div>

      {/* 內容區塊 */}
      <div className="relative z-10" style={{ marginTop: `${headerHeight - 40}px` }}>
        <div className="rounded-t-[3rem] p-6 lg:p-8 min-h-screen" style={{ background: 'var(--color-bg-page)' }}>

          <div className="mx-auto max-w-[1440px] xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(400px,0.8fr)] xl:items-start xl:gap-8">
          <div className="min-w-0 xl:col-start-2 xl:row-start-1">
      {DESTINATIONS && tripId && <DestinationPanel trip={tripId} start={tripInfo?.start_date} end={tripInfo?.end_date} writable={canEditCurrency} />}
            {MULTI_CURRENCY ? <CurrencyPanel tripId={tripId!} expenses={expenses} members={members} baseCurrency={baseCurrency} myId={myId} canEdit={canEditCurrency} settings={currencySettings} onSettle={handleSettleDebt} /> : <>
            {/* 總額統計卡片 */}
            <div className="bg-gradient-to-br from-[var(--color-primary)] to-[var(--color-primary-strong)] p-6 rounded-xl shadow-lg mb-6 text-on-primary">
              <p className="text-xs lg:text-[15px] font-bold text-on-primary uppercase tracking-widest mb-1">Total Expenses</p>
              <p className="text-4xl lg:text-5xl font-black font-mono">${totalExpenses.toFixed(0)}</p>
              <p className="text-xs lg:text-[15px] text-on-primary mt-2">{expenses.length} 筆紀錄 · {members.length} 位成員</p>
            </div>

            {/* 成員墊付比例 (簡單圓形圖示) */}
            {Object.keys(categoryMap).length > 0 && (
              <div className="bg-surface p-5 rounded-xl shadow-sm mb-6 border border-[var(--color-border-hairline)]">
                <h3 className="text-xs lg:text-[15px] font-bold text-[var(--color-ink-muted)] tracking-normal mb-4">墊付比例</h3>
                <div className="flex gap-3 flex-wrap">
                  {Object.entries(categoryMap).map(([name, amount], i) => (
                    <div key={name} className="flex items-center gap-2 bg-[var(--color-bg-page)] px-3 py-2 rounded-xl">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: pieColors[i % pieColors.length] }} />
                      <span className="text-xs lg:text-[15px] font-bold">{name}</span>
                      <span className="text-xs lg:text-[15px] text-[var(--color-ink-muted)] font-mono">${(amount as number).toFixed(0)}</span>
                      <span className="text-[11px] lg:text-[13px] text-[var(--color-ink-muted)]">({((amount as number) / totalExpenses * 100).toFixed(0)}%)</span>
                    </div>
                  ))}
                </div>
                {/* 進度條 */}
                <div className="flex h-2 rounded-full overflow-hidden mt-4">
                  {Object.entries(categoryMap).map(([name, amount], i) => (
                    <div
                      key={name}
                      className="h-full transition-all duration-700"
                      style={{
                        width: `${(amount as number) / totalExpenses * 100}%`,
                        backgroundColor: pieColors[i % pieColors.length]
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* 結清建議卡片 */}
            <div className="bg-surface p-6 rounded-xl shadow-sm mb-6 border border-[var(--color-border-brand)]">
              <div className="flex justify-between items-center mb-5">
                <h2 className="text-xs lg:text-[15px] font-bold text-[var(--color-primary-strong)] tracking-normal px-2 py-1 bg-[var(--color-primary-soft)] rounded-lg">最佳結清路徑</h2>
                <span className="text-[11px] lg:text-[13px] text-[var(--color-ink-muted)] font-mono">ALGORITHM V3.1</span>
              </div>

              {balanceError ? <p role="alert">{balanceError}結算暫停。</p> : transactions.length > 0 ? (
                <div className="space-y-3">
                  {transactions.map((t, i) => (
                    <div key={i} className="flex justify-between items-center bg-[var(--color-bg-page)] p-4 lg:py-5 rounded-2xl border border-[var(--color-border-hairline)] card-hover">
                      <div className="flex flex-col">
                        <span className="text-[11px] lg:text-[13px] text-[var(--color-ink-muted)] font-bold uppercase">Debtor</span>
                        <span className="font-bold text-red-700">{memberName(t.from)}</span>
                      </div>
                      <div className="flex flex-col items-center px-4 flex-1">
                        <span className="text-[var(--color-ink-subtle)] text-xl">→</span>
                        <span className="font-mono font-bold text-[var(--color-primary-strong)] text-lg lg:text-xl">${t.amt.toFixed(0)}</span>
                      </div>
                      <div className="flex flex-col items-end mr-4">
                        <span className="text-[11px] lg:text-[13px] text-[var(--color-ink-muted)] font-bold uppercase text-right">Creditor</span>
                        <span className="font-bold text-[var(--color-primary-strong)]">{memberName(t.to)}</span>
                      </div>
                      <button disabled={expenseLocked || (membershipEnabled && t.from !== myId)} onClick={() => handleSettleDebt(t.from, t.to, t.amt)} className="px-3 py-2 bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)] hover:bg-[var(--color-primary-soft-hover)] font-bold text-xs lg:text-[15px] rounded-xl transition-colors whitespace-nowrap">清帳</button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8">
                  <Receipt className="w-8 h-8 text-[var(--color-border-brand)] mx-auto mb-2 opacity-70" />
                  <p className="text-[var(--color-ink-muted)] italic text-sm lg:text-base font-medium">目前帳目已平清</p>
                </div>
              )}
            </div>

            {/* 成員個人紀錄 (Member Ledger) */}
            <div className="bg-surface p-6 rounded-xl shadow-sm mb-6 border border-[var(--color-border-hairline)]">
              <div className="flex justify-between items-center mb-5">
                <h2 className="text-xs lg:text-[15px] font-bold text-[var(--color-ink-muted)] tracking-normal px-2 py-1 bg-[var(--color-bg-page)] rounded-lg">個人花費紀錄</h2>
                <select value={selectedLedgerMember} onChange={e => setSelectedLedgerMember(e.target.value)} className="bg-[var(--color-bg-page)] border-none rounded-xl px-3 py-1 text-sm lg:text-base font-bold text-[var(--color-ink)] outline-none cursor-pointer hover:bg-[var(--color-primary-soft)] transition-colors">
                  <option value="">選擇成員...</option>
                  {members.map(m => (
                    <option key={m.id} value={memberKey(m)}>{m.nickname}</option>
                  ))}
                </select>
              </div>

              {selectedLedgerMember ? (() => {
                const memberTxs = expenses.filter(e => !e.is_transfer && ((stableMemberIds ? resolveKey(e.payer) : e.payer) === selectedLedgerMember || e.participants.some(key => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)));
                const totalPaid = memberTxs.filter(e => (stableMemberIds ? resolveKey(e.payer) : e.payer) === selectedLedgerMember).reduce((acc, e) => acc + Number(e.amount), 0);
                const totalOwed = memberTxs.reduce((acc, e) => {
                  if (e.split_type === 'custom' && e.split_details) {
                    return acc + Number(Object.entries(e.split_details).find(([key]) => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)?.[1] ?? 0);
                  } else if (e.participants.some(key => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)) {
                    return acc + (Number(e.amount) / e.participants.length);
                  }
                  return acc;
                }, 0);

                return (
                  <div className="space-y-4">
                    <div className="flex gap-4 mb-4">
                      <div className="flex-1 bg-[var(--color-primary-soft)] p-3 rounded-xl flex flex-col items-center">
                         <span className="text-xs lg:text-[15px] font-bold text-[var(--color-primary-strong)]">總墊付</span>
                         <span className="font-mono font-black text-[var(--color-primary-strong)] text-lg lg:text-xl">${totalPaid.toFixed(0)}</span>
                      </div>
                      <div className="flex-1 bg-red-50 p-3 rounded-xl flex flex-col items-center">
                         <span className="text-xs lg:text-[15px] font-bold text-red-700">總分攤 (應付)</span>
                         <span className="font-mono font-black text-red-600 text-lg lg:text-xl">${totalOwed.toFixed(0)}</span>
                      </div>
                    </div>
                    <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                      {memberTxs.map(exp => {
                         let myShare = 0;
                         if (exp.split_type === 'custom' && exp.split_details) {
                           myShare = Number(Object.entries(exp.split_details).find(([key]) => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)?.[1] ?? 0);
                         } else if (exp.participants.some(key => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)) {
                           myShare = Number(exp.amount) / exp.participants.length;
                         }
                         const iPaid = exp.payer === selectedLedgerMember;
                       
                         return (
                           <div key={exp.id} className="flex justify-between items-center text-sm lg:text-base p-3 bg-[var(--color-bg-page)] rounded-xl border border-transparent hover:border-[var(--color-border)] transition-colors">
                             <div className="flex flex-col">
                               <span className="font-bold text-[var(--color-ink)] text-xs lg:text-[15px]">{exp.item_name}</span>
                               <span className="text-[11px] lg:text-[13px] text-[var(--color-ink-muted)] font-bold">{new Date(exp.created_at).toLocaleDateString()}</span>
                             </div>
                             <div className="flex items-center gap-4 text-right">
                               {myShare > 0 && <div className="flex flex-col items-end"><span className="text-[11px] lg:text-[13px] text-red-700 font-bold tracking-normal mb-0.5">被分攤</span><span className="font-mono text-red-700 font-bold leading-none">${myShare.toFixed(0)}</span></div>}
                               {iPaid && <div className="flex flex-col items-end"><span className="text-[11px] lg:text-[13px] text-[var(--color-primary-strong)] font-bold tracking-normal mb-0.5">代墊</span><span className="font-mono text-[var(--color-primary-strong)] font-bold leading-none">${Number(exp.amount).toFixed(0)}</span></div>}
                             </div>
                           </div>
                         );
                      })}
                      {memberTxs.length === 0 && <p className="text-center text-xs lg:text-[15px] text-[var(--color-ink-muted)] py-4 font-bold">目前沒有相關花費紀錄</p>}
                    </div>
                  </div>
                );
              })() : (
                <div className="text-center py-6 text-xs lg:text-[15px] text-[var(--color-ink-muted)] font-bold bg-[var(--color-bg-page)] rounded-xl border border-dashed border-[var(--color-border-strong)]">請選擇上方選單以查看個人帳本明細</div>
              )}
            </div>
            </>}
          </div>
          {/* 支出歷史清單 */}
          <div className="min-w-0 space-y-3 lg:space-y-4 pb-24 xl:col-start-1 xl:row-start-1">
            <h3 className="text-xs lg:text-[15px] font-bold text-[var(--color-ink-muted)] tracking-normal px-1 mb-2">支出明細 (RECENT ACTIVITY)</h3>
            {MULTI_CURRENCY && <div className="flex flex-wrap gap-2" aria-label="費用類型篩選">{Object.entries({ all: '全部', ...kindLabels }).map(([key, label]) => <button key={key} aria-pressed={kindFilter === key} onClick={() => setKindFilter(key)} className={`px-3 py-2 rounded-xl ${kindFilter === key ? 'bg-[var(--color-primary)] text-on-primary' : 'bg-surface'}`}>{label}</button>)}</div>}
            {loading ? <ExpenseSkeleton /> :
              shownExpenses.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state-icon"><Receipt className="w-12 h-12 text-[var(--color-ink-muted)]" /></div>
                  <h3 className="text-lg lg:text-xl font-bold mb-2" style={{ color: 'var(--color-ink-muted)' }}>還沒有支出紀錄</h3>
                  <p className="text-sm lg:text-base" style={{ color: 'var(--color-ink-muted)' }}>點擊右下角的 {<DollarSign className="inline w-4 h-4" />} 按鈕開始記帳！</p>
                </div>
              ) :
              shownExpenses.map(exp => (
                <div key={exp.id} className={`p-5 lg:p-6 lg:gap-4 rounded-xl shadow-sm flex justify-between items-center border border-transparent transition-all card-hover group ${exp.is_transfer ? 'bg-[var(--color-primary-soft)]/40 hover:border-[var(--color-border-brand)]' : 'bg-surface hover:border-[var(--color-border-brand)]'}`}>
                  <div className="min-w-0 break-words">
                    <span className={`text-[11px] lg:text-[13px] font-bold px-2 py-0.5 rounded-full tracking-tighter mb-2 inline-block ${exp.is_transfer ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)]' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'}`}>
                      {memberName(exp.payer)} {exp.is_transfer ? '還款' : '墊付'} {MULTI_CURRENCY && kindLabels[exp.kind ?? 'actual']}
                    </span>
                    <h4 className="font-bold text-[var(--color-ink)] text-lg lg:text-xl leading-none lg:leading-snug mb-1">{exp.item_name}</h4>
                    {exp.is_transfer ? (
                       <p className="text-xs lg:text-[15px] text-[var(--color-primary-strong)] font-medium">還給：{exp.participants.map(memberName).join(', ')}</p>
                    ) : (
                       <p className="text-xs lg:text-[15px] lg:leading-relaxed text-[var(--color-ink-muted)] font-medium">參與：{exp.participants.map(memberName).join(', ')}</p>
                    )}
                    {exp.split_type === 'custom' && !exp.is_transfer && exp.split_details && (
                      <p className="text-[11px] lg:text-[13px] text-orange-700 font-bold mt-0.5">
                        自訂分攤：{Object.entries(exp.split_details).filter(([, v]) => Number(v) > 0).map(([name, v]) => `${memberName(name)} ${MULTI_CURRENCY ? (exp.currency ?? 'TWD') + ' ' + Number(v) : '$' + Number(v).toFixed(0)}`).join('・')}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`font-mono font-bold text-[var(--color-ink)] mr-2 ${MULTI_CURRENCY ? 'text-sm lg:text-xl max-w-[48vw] break-words' : 'text-xl lg:text-2xl'}`}>{MULTI_CURRENCY ? <ConvertedAmount amount={exp} base={currencyCode(baseCurrency)} rates={currencySettings.rates.data ?? []} /> : `$${Number(exp.amount).toFixed(0)}`}</span>
                    {/* 操作鈕常駐（行動裝置沒有 hover） */}
                    <div className="flex flex-col gap-1">
                      {(!membershipEnabled||exp.created_by===myId)&&<button disabled={expenseLocked} onClick={() => handleEditClick(exp)} className="p-1.5 lg:p-2.5 bg-[var(--color-bg-page)] rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-primary-strong)] hover:bg-[var(--color-primary-soft)] transition-all" title="編輯">
                        <Edit2 className="w-4 h-4" />
                      </button>}
                      <button disabled={expenseLocked} onClick={() => handleCopyClick(exp)} className="p-1.5 lg:p-2.5 bg-[var(--color-bg-page)] rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-primary-strong)] hover:bg-[var(--color-primary-soft)] transition-all" title="複製">
                        <Copy className="w-4 h-4" />
                      </button>
                      {(!membershipEnabled||exp.created_by===myId)&&<button disabled={expenseLocked} aria-label={`刪除支出 ${exp.item_name}`} onClick={() => handleDelete(exp.id)} className="p-1.5 lg:p-2.5 bg-[var(--color-bg-page)] rounded-lg text-[var(--color-ink-muted)] hover:text-red-500 hover:bg-red-50 transition-all" title="刪除">
                        <Trash2 className="w-4 h-4" />
                      </button>}
                    </div>
                  </div>
                </div>
              ))
            }
          </div>
          </div>
        </div>
      </div>

      {/* FAB 按鈕 */}
      <button
        disabled={expenseLocked}
        aria-label="新增支出"
        onClick={() => {
          setEditingId(null); setItem(''); setAmount(''); setSplitDetails({});
          setSplitType('equal');
          if (MULTI_CURRENCY) {
            const last = DESTINATIONS ? destinations.segment?.currency : localStorage.getItem(`trip-currency:${tripId}`);
            setCurrency(last && Object.hasOwn(currencyExponents, last) ? last as Currency : currencyCode(baseCurrency));
            setKind('actual'); setCategory('other'); setCustomLabel('');
          }
          if (members && members.length > 0) {
            setPayer(memberKey(members[0]));
            setSelectedFriends(members.map(memberKey));
          }
          setFormOpen(true);
        }}
        className="fab-button bg-[var(--color-primary)] text-on-primary hover:shadow-[0_8px_40px_var(--color-shadow)] flex items-center justify-center"
      >
        <DollarSign className="w-8 h-8" />
      </button>

      {/* 新增/編輯支出 Modal */}
      <Modal isOpen={isFormOpen} onClose={() => setFormOpen(false)} title={editingId ? "編輯支出紀錄" : "新增支出紀錄"}>
        <form onSubmit={handleAddExpense}>
          <div className="space-y-5">
            <div>
              <label className="text-xs lg:text-[15px] text-[var(--color-ink-muted)] font-bold ml-1">項目內容</label>
              <input placeholder="例如：晚餐、油錢" value={item} onChange={e => setItem(e.target.value)} className="w-full border-none p-4 rounded-xl bg-[var(--color-bg-page)] mt-1 outline-none focus:ring-2 focus:ring-[var(--color-primary)] transition-all" />
            </div>
            <div>
              <label className="text-xs lg:text-[15px] text-[var(--color-ink-muted)] font-bold ml-1">金額 ({MULTI_CURRENCY ? currency : 'TWD'})</label>
              <input type="number" min={MULTI_CURRENCY ? "0" : undefined} step={MULTI_CURRENCY ? amountStep(currency) : undefined} placeholder="0" value={amount} onChange={e => setAmount(e.target.value)} className="w-full border-none p-4 rounded-xl bg-[var(--color-bg-page)] mt-1 outline-none font-mono text-lg lg:text-xl focus:ring-2 focus:ring-[var(--color-primary)] transition-all" />
            </div>
            {MULTI_CURRENCY && <div className="space-y-3">
              <label>幣別<select aria-label="支出幣別" className="w-full p-4 rounded-xl bg-[var(--color-bg-page)]" value={currency} onChange={e => setCurrency(e.target.value as Currency)}>{[...new Set([baseCurrency, currency, ...Object.keys(currencyExponents), 'KRW', 'TWD', ...(currencySettings.rates.data ?? []).map(r => r.currency)])].map(c => <option key={c}>{c}</option>)}</select></label>
              <label>費用類型<select aria-label="費用類型" className="w-full p-4 rounded-xl bg-[var(--color-bg-page)]" value={kind} onChange={e => setKind(e.target.value as typeof kind)}>{Object.entries(kindLabels).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
              <label>分類<select aria-label="支出分類" className="w-full p-4 rounded-xl bg-[var(--color-bg-page)]" value={category} onChange={e => setCategory(e.target.value as BudgetCategory)}>{Object.entries(categoryLabels).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
              {category === 'custom' && <label>自訂分類名稱<input className="w-full p-4 rounded-xl bg-[var(--color-bg-page)]" value={customLabel} onChange={e => setCustomLabel(e.target.value)} required /></label>}
              {amount && (() => { try { return <p><ConvertedAmount amount={{ amount: Number(amount), amount_minor: fromDecimal(amount, currency).amountMinor, currency } as Expense} base={currencyCode(baseCurrency)} rates={currencySettings.rates.data ?? []} /></p>; } catch { return <p role="alert">金額小數位不符合幣別</p>; } })()}
            </div>}
            <div>
              <label className="text-xs lg:text-[15px] text-[var(--color-ink-muted)] font-bold ml-1">代墊成員</label>
              <select value={payer} onChange={e => setPayer(e.target.value)} className="w-full border-none p-4 rounded-xl bg-[var(--color-bg-page)] mt-1 outline-none appearance-none font-bold">
                {members.map(m => <option key={m.id} value={memberKey(m)}>{m.nickname}</option>)}
              </select>
            </div>
            <div>
              <div className="flex justify-between items-end mb-2">
                <label className="text-xs lg:text-[15px] text-[var(--color-ink-muted)] font-bold ml-1">分攤對象</label>
                <div className="flex bg-[var(--color-surface-muted)] rounded-lg p-0.5">
                  <button type="button" onClick={() => setSplitType('equal')} className={`px-3 py-1 text-xs lg:text-[15px] font-bold rounded-md transition-all ${splitType === 'equal' ? 'bg-surface shadow-sm text-[var(--color-ink)]' : 'text-[var(--color-ink-muted)]'}`}>均分</button>
                  <button type="button" onClick={() => setSplitType('custom')} className={`px-3 py-1 text-xs lg:text-[15px] font-bold rounded-md transition-all ${splitType === 'custom' ? 'bg-surface shadow-sm text-[var(--color-ink)]' : 'text-[var(--color-ink-muted)]'}`}>自訂</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {members.map(m => (
                  <button
                    key={m.id} type="button"
                    onClick={() => {
                        if (selectedFriends.includes(memberKey(m))) {
                            setSelectedFriends(selectedFriends.filter(f => f !== memberKey(m)));
                        } else {
                            setSelectedFriends([...selectedFriends, memberKey(m)]);
                        }
                    }}
                    className={`px-4 py-2 rounded-xl text-xs lg:text-[15px] font-bold transition-all ${selectedFriends.includes(memberKey(m)) ? 'bg-[var(--color-primary)] text-on-primary shadow-md scale-105' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-hover)]'}`}
                  >
                    {m.nickname}
                  </button>
                ))}
              </div>

              {/* 自訂分攤輸入區 */}
              {splitType === 'custom' && selectedFriends.length > 0 && (
                <div className="mt-4 bg-orange-50 p-4 lg:py-5 rounded-2xl border border-orange-100">
                  <h4 className="text-xs lg:text-[15px] font-bold text-orange-700 mb-3 tracking-normal">輸入各自分攤金額</h4>
                  <div className="space-y-2">
                    {selectedFriends.map(friend => (
                      <div key={friend} className="flex items-center justify-between gap-3">
                        <span className="text-sm lg:text-base font-bold text-[var(--color-ink)] w-20">{memberName(friend)}</span>
                        <input
                          type="number" min={MULTI_CURRENCY ? "0" : undefined} step={MULTI_CURRENCY ? amountStep(currency) : undefined} placeholder="0"
                          value={splitDetails[friend] || ''}
                          onChange={e => setSplitDetails({...splitDetails, [friend]: e.target.value})}
                          className="flex-1 border-none p-2 rounded-xl bg-surface outline-none font-mono text-sm lg:text-base focus:ring-2 focus:ring-orange-400 text-right"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 pt-3 border-t border-orange-200/50 flex justify-between items-center text-xs lg:text-[15px] font-bold">
                    <span className="text-orange-800">目前總分攤：</span>
                    <span className={`${Math.abs(selectedFriends.reduce((acc, f) => acc + parseFloat(splitDetails[f] || '0'), 0) - (parseFloat(amount) || 0)) < 1 ? 'text-[var(--color-primary-strong)]' : 'text-red-700'} font-mono text-sm lg:text-base`}>
                      ${selectedFriends.reduce((acc, f) => acc + parseFloat(splitDetails[f] || '0'), 0).toFixed(0)} / ${amount || 0}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="flex gap-3 mt-10">
            <button type="button" onClick={() => setFormOpen(false)} className="flex-1 py-4 bg-[var(--color-surface-muted)] text-[var(--color-ink)] rounded-xl font-bold hover:bg-[var(--color-surface-hover)] transition-colors">取消</button>
            <button type="submit" className="flex-1 py-4 bg-[var(--color-primary)] text-on-primary rounded-xl font-bold shadow-lg active:scale-95 transition-all hover:bg-[var(--color-primary-strong)]">儲存</button>
          </div>
        </form>
      </Modal>

      <BottomTabs />
    </div>
  );
}
