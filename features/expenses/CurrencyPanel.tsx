'use client';
import {membershipEnabled} from '@/features/management/hooks';
import { isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useState } from 'react';
import type { Expense, Member } from '@/lib/types';
import { currencyExponents, fromDecimal, money, sumByCurrency } from '@/lib/domain/money';
import type { Currency } from '@/lib/domain/money';
import type { BudgetCategory } from '@/lib/domain/budget';
import { baseMoney, budgetSummary, categoryLabels, currencyCode, currencySettlement, currencyTotals, decimal, expenseMoney, formatMoney, kindLabels } from './currency';
import { useCurrencySettings } from './hooks/useCurrencySettings';
import { useToast } from '@/components/Toast';
export function ConvertedAmount({ amount, base, rates }: { amount: Expense; base: Currency; rates: Parameters<typeof baseMoney>[2] }) {
  let label: string;
  try {
    label = formatMoney(expenseMoney(amount));
    try {
      const result = baseMoney(amount, base, rates);
      if ((amount.currency ?? 'TWD') !== base) label += ` ≈ ${formatMoney(result.value)}（匯率 ${result.rate}，${result.source}）`;
    } catch (error) { label += ` · ${(error as Error).message}`; }
  } catch (error) { label = `金額待確認：${(error as Error).message}`; }
  return <span>{label}</span>;
}
const card = 'bg-surface p-5 rounded-xl shadow-sm mb-6 border border-[var(--color-border-hairline)] space-y-3';
const field = 'w-full bg-[var(--color-bg-page)] p-3 rounded-xl border border-[var(--color-border)]';
const button = 'px-4 py-3 rounded-xl bg-[var(--color-primary)] text-on-primary font-bold disabled:opacity-50';
export default function CurrencyPanel({ tripId, expenses, members, baseCurrency, myId, canEdit, settings, onSettle }: {
  tripId: string; expenses: Expense[]; members: Member[]; baseCurrency: string; myId: string | null; canEdit: boolean;
  settings: ReturnType<typeof useCurrencySettings>; onSettle: (from: string, to: string, amount: number, currency: Currency) => void;
}) {
  const { toast } = useToast();
  const [rateCurrency, setRateCurrency] = useState<Currency>('KRW'), [rate, setRate] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('food'), [limit, setLimit] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState<Currency>('TWD'), [scopeMember, setScopeMember] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [budgetScope, setBudgetScope] = useState('');
  const rates = settings.rates.data ?? [], budgets = settings.budgets.data ?? [];
  let base: Currency;
  try { base = currencyCode(baseCurrency); } catch (error) { return <p role="alert">{(error as Error).message}</p>; }
  if (settings.rates.isPending || settings.budgets.isPending) return <p role="status">載入匯率與預算中…</p>;
  if (settings.rates.error || settings.budgets.error) return <div role="alert" className={card}>匯率或預算載入失敗，結算暫停。<button className={button} onClick={() => { void settings.rates.refetch(); void settings.budgets.refetch(); }}>重試</button></div>;
  let invalidAmount = '';
  try { expenses.forEach(expenseMoney); } catch (error) { invalidAmount = (error as Error).message; }
  if (invalidAmount) return <p role="alert" className={card}>原幣金額待確認，結算與預算暫停：{invalidAmount}</p>;
  const totals = currencyTotals(expenses, base, rates), settlement = currencySettlement(members, expenses, base, rates);
  const name = (id: string) => members.find(m => m.id === id)?.nickname ?? id;
  const summary = budgetSummary(expenses, budgets, budgetScope || undefined, members);
  const joined = (values: ReturnType<typeof sumByCurrency>) => values.map(formatMoney).join('、') || '—';
  return <>
    <section className={card} aria-label="多幣別總額">
      <h2 className="font-bold">實支總額</h2>
      <p>{joined(totals.grouped)}</p>
      {totals.base === null ? <p role="alert">{totals.warning}，待換算</p> : <p className="text-xl font-bold">結算幣別總額：{formatMoney(money(totals.base, base))}</p>}
      {(['planned', 'prepaid'] as const).map(kind => <p key={kind}>{kindLabels[kind]}：{joined(sumByCurrency(expenses.filter(e => e.kind === kind && !e.is_transfer).map(expenseMoney)))}</p>)}
      <p className="text-sm text-[var(--color-ink-muted)]">已付款尚未記帳不列入實支；預估與實支分開呈現。</p>
    </section>
    <section className={card} aria-label="多幣別結算">
      <h3>各幣別結算摘要</h3>{totals.grouped.map(total=>{const separate=currencySettlement(members,expenses.filter(e=>(e.currency??'TWD')===total.currency),total.currency,[]);return <div key={total.currency}><strong>{total.currency}</strong>{Object.entries(separate.balances??{}).map(([id,n])=><p key={id}>{name(id)}：{formatMoney(money(n.toString(),total.currency))}</p>)}{separate.transfers?.map((t,i)=><div key={i}><span>{name(t.from)} → {name(t.to)} {formatMoney(t.amount)}</span>{membershipEnabled&&canEdit&&t.from===myId&&<button className={button} onClick={()=>onSettle(t.from,t.to,Number(decimal(t.amount)),total.currency)}>以 {total.currency} 結清</button>}</div>)}</div>;})}
      <h2 className="font-bold">最佳結清路徑（{base}）</h2>
      {settlement.warnings.length ? <div role="alert">無法完成結算；請補齊資料。{settlement.warnings.map((w, i) => <p key={i}>{w}</p>)}</div> : <>
        {Object.entries(settlement.balances!).map(([id, n]) => <p key={id}>{name(id)} · 墊付 {formatMoney(money(settlement.paid[id].toString(), base))} · 分攤 {formatMoney(money(settlement.owed[id].toString(), base))} · 餘額 {formatMoney(money(n.toString(), base))}</p>)}
        {!settlement.transfers.length && <p>目前帳目已平清</p>}
        {settlement.transfers.map((t, i) => <div key={i} className="flex flex-wrap items-center gap-2"><span>{name(t.from)} → {name(t.to)} {formatMoney(t.amount)}</span>{canEdit && (!membershipEnabled||(t.from===myId && expenses.every(e=>(e.currency??'TWD')===base))) && <button className={button} onClick={() => onSettle(t.from, t.to, Number(decimal(t.amount)), base)}>清帳</button>}</div>)}
      </>}
      {settlement.usedRates.map((r, i) => <p className="text-sm text-[var(--color-ink-muted)]" key={i}>{r}</p>)}
    </section>
    <section className={card} aria-label="手動匯率">
      <h2 className="font-bold">匯率</h2>
      <p>1 單位原幣 = 多少 {base}；已存付款快照不隨旅程匯率變動。</p>
      {rates.map(r => <p key={r.currency}>{r.currency} → {base}：{r.rate_to_base}（手動，{r.recorded_at.slice(0, 10)}）</p>)}
      {canEdit && <form className="space-y-2" onSubmit={async e => {
        e.preventDefault();
        try {
          if (!myId || !/^\d+(?:\.\d{1,8})?$/.test(rate) || Number(rate) <= 0 || Number(rate) >= 1e10) throw new Error('匯率必須為正數，最多八位小數');
          await settings.saveRate.mutateAsync({ trip_id: tripId, currency: rateCurrency, rate_to_base: rate, source: 'manual', recorded_by: myId, recorded_at: new Date().toISOString() });
          toast('匯率已儲存', 'success');
        } catch (error) { if (isSessionChangedError(error)) return; toast((error as Error).message, 'error'); }
      }}>
        <label>匯率幣別<select aria-label="匯率幣別" className={field} value={rateCurrency} onChange={e => setRateCurrency(e.target.value as Currency)}>{Object.keys(currencyExponents).filter(c => c !== base).map(c => <option key={c}>{c}</option>)}</select></label>
        <label>手動匯率<input aria-label="手動匯率" className={field} inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} required /></label>
        <button className={button} disabled={settings.saveRate.isPending}>儲存匯率</button>
      </form>}
    </section>
    <section className={card} aria-label="分類預算">
      <h2 className="font-bold">分類預算與比較</h2>
      <label>比較範圍<select className={field} value={budgetScope} onChange={e => setBudgetScope(e.target.value)}><option value="">全旅程</option>{members.map(m => <option key={m.id} value={m.id}>{m.nickname}</option>)}</select></label>
      {summary.filter(r => r.actual.length || r.planned.length || budgets.some(b => b.category === r.category && b.custom_label === (r.customLabel ?? ''))).map(r => <div key={`${r.category}:${r.customLabel}`} className="text-sm space-y-1">
        <p className="font-bold">{categoryLabels[r.category]} {r.customLabel}</p>
        <p>預估 {joined(r.planned)} · 實支 {joined(r.actual)}</p><p>預算減實支 {joined(r.budgetRemaining)} · 預估減實支 {joined(r.estimateMinusActual)}</p>
        {r.hasUnknown && <p>個人分攤資料待確認</p>}
      </div>)}
      {canEdit && <form className="space-y-2" onSubmit={async e => {
        e.preventDefault();
        try {
          const value = fromDecimal(limit, budgetCurrency);
          if (BigInt(value.amountMinor) < BigInt(0) || (category === 'custom' && !customLabel.trim())) throw new Error('請填寫有效預算與自訂分類');
          await settings.saveBudget.mutateAsync({ trip_id: tripId, category, custom_label: category === 'custom' ? customLabel.trim() : '', scope: scopeMember ? 'person' : 'trip', member_id: scopeMember, currency: budgetCurrency, amount_minor: value.amountMinor });
          toast('預算已儲存', 'success');
        } catch (error) { if (isSessionChangedError(error)) return; toast((error as Error).message, 'error'); }
      }}>
        <label>預算分類<select aria-label="預算分類" className={field} value={category} onChange={e => setCategory(e.target.value as BudgetCategory)}>{Object.entries(categoryLabels).map(([c, label]) => <option key={c} value={c}>{label}</option>)}</select></label>
        {category === 'custom' && <label>自訂分類名稱<input className={field} value={customLabel} onChange={e => setCustomLabel(e.target.value)} required /></label>}
        <label>預算範圍<select aria-label="預算範圍" className={field} value={scopeMember} onChange={e => setScopeMember(e.target.value)}><option value="">全旅程</option>{members.map(m => <option key={m.id} value={m.id}>{m.nickname}</option>)}</select></label>
        <label>預算幣別<select aria-label="預算幣別" className={field} value={budgetCurrency} onChange={e => setBudgetCurrency(e.target.value as Currency)}>{Object.keys(currencyExponents).map(c => <option key={c}>{c}</option>)}</select></label>
        <label>預算金額<input aria-label="預算金額" className={field} inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} required /></label>
        <button className={button} disabled={settings.saveBudget.isPending}>儲存預算</button>
      </form>}
    </section>
  </>;
}
