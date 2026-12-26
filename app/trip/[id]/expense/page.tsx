'use client';
import DestinationPanel from '@/features/destinations/DestinationPanel';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import { useRecordState } from '@/features/records/hooks';
import { confirmInSession, isSessionChangedError } from '@/features/auth/sessionBoundary';
import QueryError from '@/components/QueryError';
import { membershipEnabled } from '@/features/management/hooks';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import type { Expense } from '@/lib/types';
import { Menu, Plus } from 'lucide-react';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { useExpenses } from '@/features/expenses/hooks/useExpenses';
import { useSaveExpense, useDeleteExpense, useSettleDebt } from '@/features/expenses/hooks/useExpenseMutations';
import { computeBalances, getTransactions } from '@/features/expenses/settle';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import { currencyExponents } from '@/lib/domain/money';
import type { Currency } from '@/lib/domain/money';
import type { BudgetCategory } from '@/lib/domain/budget';
import { currencyCode, decimal, expenseMoney, kindLabels } from '@/features/expenses/currency';
import { expensePayload, parseExpenseAmount, type ExpenseInput } from '@/features/expenses/payload';
import { useCurrencySettings } from '@/features/expenses/hooks/useCurrencySettings';
import CurrencyPanel from '@/features/expenses/CurrencyPanel';
import { Disclosure, PageHead } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { sceneFor } from '@/lib/scene';
import { ExpenseForm } from '@/features/expenses/components/ExpenseForm';
import { LegacySummary } from '@/features/expenses/components/LegacySummary';
import { ExpenseList } from '@/features/expenses/components/ExpenseList';
import '@/features/expenses/expense.css';
export default function TripExpensePage() {
  const router = useRouter();
  const queryOpened = useRef(false);
  const params = useParams();
  const tripId = Array.isArray(params.id) ? params.id[0] : params.id;
  const destinations = useDestinations(tripId);
  // 伺服器資料改由 feature hooks 提供（useExpenses 內含 Realtime 訂閱）
  const { data: tripInfo } = useTrip(tripId);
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
  const memberKey = (m: {
    id: string;
    nickname: string;
  }) => stableMemberIds ? m.id : m.nickname;
  const memberName = (key: string) => members.find(m => m.id === key)?.nickname ?? key;
  const resolveKey = (key: string) => members.find(m => m.id === key)?.id ?? (members.filter(m => m.nickname === key).length === 1 ? members.find(m => m.nickname === key)!.id : key);
  const shownExpenses = MULTI_CURRENCY && kindFilter !== 'all' ? expenses.filter(e => (e.kind ?? 'actual') === kindFilter && !e.is_transfer) : expenses;
  const deleteExpense = useDeleteExpense(tripId);
  const settleDebt = useSettleDebt(tripId);
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isFormOpen, setFormOpen] = useState(false);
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
  const { expenseLocked } = useRecordState(tripId);
  const canEditCurrency = !expenseLocked && (isAdmin || members.some(m => m.id === myId));
  const [ledgerDraft, setSelectedLedgerMember] = useState<string | null>(null);
  const selectedLedgerMember = ledgerDraft ?? (members.find(m => m.id === myId) ? memberKey(members.find(m => m.id === myId)!) : '');
  const handleEditClick = (exp: Expense) => {
    setEditingId(exp.id);
    setItem(exp.item_name);
    setAmount(MULTI_CURRENCY ? decimal(expenseMoney(exp)) : exp.amount.toString());
    if (MULTI_CURRENCY) {
      setCurrency(currencyCode(exp.currency ?? 'TWD'));
      setKind(exp.kind ?? 'actual');
      setCategory(exp.category ?? 'other');
      setCustomLabel(exp.custom_label ?? '');
    }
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
    if (MULTI_CURRENCY) {
      setCurrency(currencyCode(exp.currency ?? 'TWD'));
      setKind(exp.kind ?? 'actual');
      setCategory(exp.category ?? 'other');
      setCustomLabel(exp.custom_label ?? '');
    }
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
    if (saveExpense.isPending)
      return;
    if (!item || !amount || selectedFriends.length === 0) {
      toast('請填寫完整資訊', 'warning');
      return;
    }
    const numAmount = parseFloat(amount);
    if (MULTI_CURRENCY) {
      try {
        parseExpenseAmount(amount, currency);
      }
      catch {
        toast('金額小數位不符合幣別', 'warning');
        return;
      }
      if (!canEditCurrency || !Number.isFinite(numAmount) || numAmount < 0) {
        toast('請填寫有效金額', 'warning');
        return;
      }
    }
    const finalSplitDetails: Record<string, number> = {};
    if (splitType === 'custom') {
      let customSum = 0;
      for (const friend of selectedFriends) {
        let friendAmt: number;
        try {
          friendAmt = MULTI_CURRENCY ? parseExpenseAmount(splitDetails[friend] || '0', currency) : parseFloat(splitDetails[friend] || '0');
        }
        catch (error) {
          toast((error as Error).message, 'warning');
          return;
        }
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
        if (category === 'custom' && !customLabel.trim())
          throw new Error('請填寫自訂分類名稱');
        expensePayload(payload, true);
      }
      await saveExpense.mutateAsync({ id: editingId, payload });
      if (MULTI_CURRENCY && !DESTINATIONS)
        localStorage.setItem(`trip-currency:${tripId}`, currency);
      toast(editingId ? '支出已更新' : '支出已記錄', 'success');
      setItem('');
      setAmount('');
      setFormOpen(false);
      setEditingId(null);
      setSplitDetails({});
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('儲存失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  const handleDelete = async (id: string) => {
    const ok = await confirmInSession(() => confirm({ message: '確定要刪除這筆支出嗎？', confirmText: '刪除', danger: true }));
    if (!ok)
      return;
    try {
      await deleteExpense.mutateAsync(id);
      toast('支出已刪除', 'info');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('刪除失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  const handleSettleDebt = async (debtor: string, creditor: string, amount: number, currency: Currency = 'TWD') => {
    const ok = await confirmInSession(() => confirm({ message: `確定記錄 ${memberName(debtor)} 償還 ${memberName(creditor)} ${MULTI_CURRENCY ? currency + ' ' + amount : '$' + amount.toFixed(0)} 嗎？`, confirmText: '確清帳', danger: false }));
    if (!ok)
      return;
    try {
      await settleDebt.mutateAsync({ debtor, creditor, amount, currency });
      toast('清帳紀錄已新增', 'success');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('清帳失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  // 餘額與最佳結清路徑（純函式，已抽到 features/expenses/settle.ts）
  let balances: Record<string, number> = {};
  let balanceError = '';
  if (!MULTI_CURRENCY && !rosterLoading) {
    try {
      balances = computeBalances(members, expenses, membershipEnabled);
    }
    catch (error) {
      balanceError = error instanceof Error ? error.message : '帳務成員關聯待確認。';
    }
  }
  const transactions = getTransactions(balances);
  const totalExpenses = (MULTI_CURRENCY ? [] : expenses).reduce((acc, e) => acc + (e.is_transfer ? 0 : (typeof e.amount === 'number' ? e.amount : parseFloat(String(e.amount)))), 0);
  const openNewExpense = () => {
    setEditingId(null);
    setItem('');
    setAmount('');
    setSplitDetails({});
    setSplitType('equal');
    if (MULTI_CURRENCY) {
      const last = DESTINATIONS ? destinations.segment?.currency : localStorage.getItem(`trip-currency:${tripId}`);
      setCurrency(last && Object.hasOwn(currencyExponents, last) ? last as Currency : currencyCode(baseCurrency));
      setKind('actual');
      setCategory('other');
      setCustomLabel('');
    }
    if (members && members.length > 0) {
      setPayer(memberKey(members[0]));
      setSelectedFriends(members.map(memberKey));
    }
    setFormOpen(true);
  };
  const openFromQuery = useEffectEvent(openNewExpense);
  useEffect(() => {
    if (queryOpened.current || loading || rosterLoading || rosterError || expensesQuery.error || !tripInfo || expenseLocked || !members.length)
      return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('new') !== '1')
      return;
    const frame = requestAnimationFrame(() => {
      if (queryOpened.current)
        return;
      queryOpened.current = true;
      openFromQuery();
      url.searchParams.delete('new');
      router.replace(url.pathname + url.search + url.hash, { scroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, rosterLoading, rosterError, expensesQuery.error, tripInfo, expenseLocked, members.length, router]);
  if (rosterError || expensesQuery.error)
    return <QueryError
      error={rosterError || expensesQuery.error}
      message={rosterError ? "成員名冊載入失敗，請重新整理後再試。" : "帳務資料載入失敗，請重試"}
      onRetry={() => { void memberQuery.refetch(); void expensesQuery.refetch(); }}
    />;
  if (MULTI_CURRENCY && (!Object.hasOwn(currencyExponents, baseCurrency) || expenses.some(e => !Object.hasOwn(currencyExponents, e.currency ?? 'TWD'))))
    return <p role="alert" className="p-4">尚未支援此帳本幣別，請先確認幣別設定，結算暫停。</p>;
  if (rosterLoading)
    return <p role="status" className="p-4">載入成員名冊中…</p>;
  const recentExpenses = (<section className="expense-history" aria-label="支出明細">
    <div className="ui-section-head">
      <h2>支出明細</h2>
      <span className="ui-muted">{shownExpenses.length} 筆</span>
    </div>
    {MULTI_CURRENCY && <div className="ui-chips" data-wrap aria-label="費用類型篩選">
      {Object.entries({ all: '全部', ...kindLabels }).map(([key, label]) => <button
        key={key}
        className="ui-chip"
        aria-pressed={kindFilter === key}
        onClick={() => setKindFilter(key)}
      >
        {label}
      </button>)}
    </div>}
    <ExpenseList
      expenses={shownExpenses}
      loading={loading}
      memberName={memberName}
      base={currencyCode(baseCurrency)}
      rates={currencySettings.rates.data ?? []}
      locked={expenseLocked}
      myId={myId}
      onEdit={handleEditClick}
      onCopy={handleCopyClick}
      onDelete={handleDelete}
    />
  </section>);
  return (<div
    className="min-h-screen relative motion-reduce:[&_*]:transition-none"
    style={{ background: 'transparent', color: 'var(--color-ink)' }}
  >
    <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="expense" />
    {expenseLocked && <p role="status" className="relative z-10 p-4">旅程帳務已鎖定或狀態尚未確認，僅供回顧。</p>}
    <main className="ui-page expense-page">
      <PageHead
        scene={sceneFor(destinations.segment?.city, tripInfo?.name)}
        title="支出與分帳"
        actions={<div className="expense-head-actions">
          <button
            type="button"
            className="ui-glass"
            aria-label="開啟選單"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu aria-hidden="true" />
          </button>
          <Button
            className="expense-head-add"
            icon={<Plus aria-hidden="true" />}
            disabled={expenseLocked}
            onClick={openNewExpense}
          >記一筆</Button>
        </div>}
      >
        {tripInfo?.name}
      </PageHead>
      <div className="expense-layout">
        <div className="expense-overview">
          {MULTI_CURRENCY ? <CurrencyPanel
            tripId={tripId!}
            expenses={expenses}
            members={members}
            baseCurrency={baseCurrency}
            myId={myId}
            canEdit={canEditCurrency}
            settings={currencySettings}
            settling={settleDebt.isPending}
            onSettle={handleSettleDebt}
            recent={recentExpenses}
          /> : <LegacySummary
            total={totalExpenses}
            balances={balances}
            balanceError={balanceError}
            transactions={transactions}
            members={members}
            expenses={expenses}
            myId={myId}
            locked={expenseLocked}
            settling={settleDebt.isPending}
            memberKey={memberKey}
            memberName={memberName}
            resolveKey={resolveKey}
            stableMemberIds={stableMemberIds}
            selectedLedgerMember={selectedLedgerMember}
            onSelectMember={setSelectedLedgerMember}
            onSettle={handleSettleDebt}
            recent={recentExpenses}
          />}
          {DESTINATIONS && tripId && <Disclosure className="expense-destination expense-tools" summary="目前目的地">
            <DestinationPanel
              trip={tripId}
              start={tripInfo?.start_date}
              end={tripInfo?.end_date}
              writable={canEditCurrency}
            />
          </Disclosure>}
        </div>
      </div>
    </main>
    {/* FAB 按鈕 */}
    <button
      disabled={expenseLocked}
      aria-label="新增支出"
      onClick={openNewExpense}
      className="fab-button expense-fab flex items-center justify-center"
    >
      <Plus aria-hidden="true" className="w-8 h-8" />
    </button>
    {/* 新增/編輯支出 Modal */}
    <Modal
      isOpen={isFormOpen}
      onClose={() => setFormOpen(false)}
      title={editingId ? "編輯支出紀錄" : "新增支出紀錄"}
    >
      <ExpenseForm
        amount={amount}
        setAmount={setAmount}
        item={item}
        setItem={setItem}
        currency={currency}
        setCurrency={setCurrency}
        baseCurrency={baseCurrency}
        destinationCurrency={destinations.segment?.currency}
        tripCurrencies={[...new Set([baseCurrency, ...(destinations.query.data?.segments.map(segment => segment.currency) ?? []), ...expenses.map(exp => exp.currency ?? 'TWD')])].filter((value): value is Currency => Object.hasOwn(currencyExponents, value))}
        rates={currencySettings.rates.data ?? []}
        category={category}
        setCategory={setCategory}
        kind={kind}
        setKind={setKind}
        customLabel={customLabel}
        setCustomLabel={setCustomLabel}
        members={members}
        memberKey={memberKey}
        memberName={memberName}
        payer={payer}
        setPayer={setPayer}
        selectedFriends={selectedFriends}
        setSelectedFriends={setSelectedFriends}
        splitType={splitType}
        setSplitType={setSplitType}
        splitDetails={splitDetails}
        setSplitDetails={setSplitDetails}
        busy={saveExpense.isPending}
        disabled={rosterLoading || !!rosterError || expenseLocked || (MULTI_CURRENCY && !canEditCurrency)}
        onSubmit={handleAddExpense}
        onClose={() => setFormOpen(false)}
      />
    </Modal>
    <BottomTabs />
  </div>);
}
