'use client';
import type { ReactNode } from 'react';
import { membershipEnabled } from '@/features/management/hooks';
import { isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useState } from 'react';
import type { Expense, Member } from '@/lib/types';
import { currencyExponents, fromDecimal, money, sumByCurrency } from '@/lib/domain/money';
import type { Currency } from '@/lib/domain/money';
import type { BudgetCategory } from '@/lib/domain/budget';
import { baseMoney, budgetSummary, categoryLabels, currencyCode, currencySettlement, currencyTotals, decimal, expenseMoney, formatMoney, kindLabels } from './currency';
import { useCurrencySettings } from './hooks/useCurrencySettings';
import { TransferRow } from './components/TransferRow';
import { BalancePill } from './components/BalancePill';
import { useToast } from '@/components/Toast';
import { Disclosure } from '@/components/ui';
import { Info, ArrowLeftRight, ChartNoAxesColumnIncreasing } from 'lucide-react';
export function ConvertedAmount({ amount, base, rates, compact = false }: {
  compact?: boolean;
  amount: Expense;
  base: Currency;
  rates: Parameters<typeof baseMoney>[2];
}) {
  let original: string, converted = '';
  try {
    original = formatMoney(expenseMoney(amount));
    try {
      const result = baseMoney(amount, base, rates);
      if ((amount.currency ?? 'TWD') !== base)
        converted = `≈ ${formatMoney(result.value)}（匯率 ${result.rate}，${result.source}）`;
    }
    catch (error) {
      converted = (error as Error).message;
    }
  }
  catch (error) {
    original = `金額待確認：${(error as Error).message}`;
  }
  return <span>
    <strong>
      {original}
    </strong>
    {converted && <small className="expense-converted" title={converted}>
      {compact ? converted.split('（')[0] : converted}
    </small>}
  </span>;
}
const card = 'ui-panel space-y-3';
const field = 'ui-input';
const button = 'ui-btn ui-btn-primary';
export default function CurrencyPanel({ tripId, expenses, members, baseCurrency, myId, canEdit, settings, onSettle, recent, settling = false }: {
  tripId: string;
  expenses: Expense[];
  members: Member[];
  baseCurrency: string;
  myId: string | null;
  canEdit: boolean;
  recent?: ReactNode;
  settling?: boolean;
  settings: ReturnType<typeof useCurrencySettings>;
  onSettle: (from: string, to: string, amount: number, currency: Currency) => void;
}) {
  const { toast } = useToast();
  const [rateCurrency, setRateCurrency] = useState<Currency>('KRW'), [rate, setRate] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('food'), [limit, setLimit] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState<Currency>('TWD'), [scopeMember, setScopeMember] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [budgetScope, setBudgetScope] = useState('');
  const rates = settings.rates.data ?? [], budgets = settings.budgets.data ?? [];
  let base: Currency;
  try {
    base = currencyCode(baseCurrency);
  }
  catch (error) {
    return <p role="alert">
      {(error as Error).message}
    </p>;
  }
  if (settings.rates.isPending || settings.budgets.isPending)
    return <>
      <p role="status">載入匯率與預算中…</p>
      {recent}
    </>;
  if (settings.rates.error || settings.budgets.error)
    return <>
      <div role="alert" className={`${card} expense-summary`}>匯率或預算載入失敗，結算暫停。<button
        className={button}
        onClick={() => { void settings.rates.refetch(); void settings.budgets.refetch(); }}
      >重試</button></div>
      {recent}
    </>;
  let invalidAmount = '';
  try {
    expenses.forEach(expenseMoney);
  }
  catch (error) {
    invalidAmount = (error as Error).message;
  }
  if (invalidAmount)
    return <>
      <p role="alert" className={`${card} expense-summary`}>原幣金額待確認，結算與預算暫停：{invalidAmount}</p>
      {recent}
    </>;
  const totals = currencyTotals(expenses, base, rates), settlement = currencySettlement(members, expenses, base, rates);
  const name = (id: string) => members.find(m => m.id === id)?.nickname ?? id;
  const summary = budgetSummary(expenses, budgets, budgetScope || undefined, members);
  const joined = (values: ReturnType<typeof sumByCurrency>) => values.map(formatMoney).join('、') || '—';
  return <>
    <section className={`${card} expense-summary`} aria-label="多幣別總額">
      <h2 className="font-bold">實支總額</h2>
      <div className="expense-stat-grid">
        {totals.grouped.map(total => {
          const separate = currencySettlement(members, expenses.filter(e => (e.currency ?? 'TWD') === total.currency), total.currency, []);
          const mine = myId ? separate.balances?.[myId] : undefined;
          return <div className="ui-panel expense-stat" key={total.currency}>
            <span className="ui-muted">
              {({ TWD: '新臺幣', KRW: '韓元', JPY: '日圓', USD: '美元', EUR: '歐元' } as const)[total.currency]}
            </span>
            <strong className="expense-stat-value ui-num">
              {formatMoney(total)}
            </strong>
            <BalancePill
              value={mine}
              amount={mine === undefined ? '' : formatMoney(money((mine < BigInt(0) ? -mine : mine).toString(), total.currency))}
            />
          </div>;
        })}
      </div>
      {!totals.grouped.length && <p>尚無實支紀錄</p>}
      <div className="expense-secondary">
        {totals.base === null ? <p role="alert">{totals.warning}，待換算</p> : totals.grouped.length > 1 ? <p className="ui-num">結算幣別總額：{formatMoney(money(totals.base, base))}</p> : null}
        {(['planned', 'prepaid'] as const).map(kind => {
          const values = sumByCurrency(expenses.filter(e => e.kind === kind && !e.is_transfer).map(expenseMoney));
          return values.length > 0 && <p key={kind}>{kindLabels[kind]}：{joined(values)}</p>;
        })}
        <Disclosure summary="金額怎麼算" icon={<Info aria-hidden="true" />}>
          <p>已付款尚未記帳不列入實支；預估與實支分開呈現。</p>
        </Disclosure>
      </div>
    </section>
    {recent}
    <section className={`${card} expense-settlement`} aria-label="多幣別結算">
      <h2 className="font-bold">最佳結清路徑（{base}）</h2>
      {settlement.warnings.length ? <div role="alert">無法完成結算；請補齊資料。{settlement.warnings.map((w, i) => <p key={i}>
        {w}
      </p>)}</div> : <>
        {!settlement.transfers.length && <p>目前帳目已平清</p>}
        {settlement.transfers.map((t, i) => <TransferRow
          key={i}
          from={{ id: t.from, name: name(t.from) }}
          to={{ id: t.to, name: name(t.to) }}
          amount={formatMoney(t.amount)}
          action={canEdit && (!membershipEnabled || (t.from === myId && expenses.every(e => (e.currency ?? 'TWD') === base))) && <button
            disabled={settling}
            className={button}
            onClick={() => onSettle(t.from, t.to, Number(decimal(t.amount)), base)}
          >清帳</button>}
        />)}
      </>}
      {!(totals.grouped.length === 1 && totals.grouped[0].currency === base) && totals.grouped.map(total => {
        const separate = currencySettlement(members, expenses.filter(e => (e.currency ?? 'TWD') === total.currency), total.currency, []);
        return separate.transfers.length > 0 && <div key={total.currency}>
          <h3 className="ui-muted">{total.currency} 原幣結清</h3>
          {separate.transfers.map((t, i) => <TransferRow
            key={i}
            from={{ id: t.from, name: name(t.from) }}
            to={{ id: t.to, name: name(t.to) }}
            amount={formatMoney(t.amount)}
            action={membershipEnabled && canEdit && t.from === myId && <button
              disabled={settling}
              className={button}
              onClick={() => onSettle(t.from, t.to, Number(decimal(t.amount)), total.currency)}
            >以 {total.currency} 結清</button>}
          />)}
        </div>;
      })}
      <Disclosure summary="各幣別結算摘要">
        {totals.grouped.length === 1 && totals.grouped[0].currency === base && <div className="expense-duplicate-settlement">
          {totals.grouped.map(total => {
            const separate = currencySettlement(members, expenses.filter(e => (e.currency ?? 'TWD') === total.currency), total.currency, []);
            return separate.transfers.length > 0 && <div key={total.currency}>
              <h3 className="ui-muted">{total.currency} 原幣結清</h3>
              {separate.transfers.map((t, i) => <TransferRow
                key={i}
                from={{ id: t.from, name: name(t.from) }}
                to={{ id: t.to, name: name(t.to) }}
                amount={formatMoney(t.amount)}
                action={membershipEnabled && canEdit && t.from === myId && <button
                  disabled={settling}
                  className={button}
                  onClick={() => onSettle(t.from, t.to, Number(decimal(t.amount)), total.currency)}
                >以 {total.currency} 結清</button>}
              />)}
            </div>;
          })}
        </div>}
        {totals.grouped.map(total => {
          const separate = currencySettlement(members, expenses.filter(e => (e.currency ?? 'TWD') === total.currency), total.currency, []);
          return <div key={total.currency} className="expense-breakdown">
            <strong>
              {total.currency}
            </strong>
            {separate.warnings.map(w => <p role="alert" key={w}>
              {w}
            </p>)}
            {Object.entries(separate.balances ?? {}).map(([id, n]) => <div className="expense-breakdown-row" key={id}>
              <b>
                {name(id)}
              </b>
              <span>墊付<br />{formatMoney(money(separate.paid[id].toString(), total.currency))}</span>
              <span>分攤<br />{formatMoney(money(separate.owed[id].toString(), total.currency))}</span>
              <span>餘額<br />{formatMoney(money(n.toString(), total.currency))}</span>
            </div>)}
          </div>;
        })}
        {settlement.balances && <div className="expense-breakdown">
          <h3>{base} 換算明細</h3>
          {Object.entries(settlement.balances).map(([id, n]) => <div className="expense-breakdown-row" key={id}>
            <b>
              {name(id)}
            </b>
            <span>墊付<br />{formatMoney(money(settlement.paid[id].toString(), base))}</span>
            <span>分攤<br />{formatMoney(money(settlement.owed[id].toString(), base))}</span>
            <span>餘額<br />{formatMoney(money(n.toString(), base))}</span>
          </div>)}
        </div>}
      </Disclosure>
      {settlement.usedRates.map((r, i) => <p className="ui-muted" key={i}>
        {r}
      </p>)}
    </section>
    <Disclosure className="expense-tools" summary="匯率" icon={<ArrowLeftRight aria-hidden="true" />}>
      <section className="space-y-3" aria-label="手動匯率">
        <p>1 單位原幣 = 多少 {base}；已存付款快照不隨旅程匯率變動。</p>
        {rates.map(r => <p key={r.currency}>{r.currency} → {base}：{r.rate_to_base}（手動，{r.recorded_at.slice(0, 10)}）</p>)}
        {canEdit && <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (!myId || !/^\d+(?:\.\d{1,8})?$/.test(rate) || Number(rate) <= 0 || Number(rate) >= 1e10)
                throw new Error('匯率必須為正數，最多八位小數');
              await settings.saveRate.mutateAsync({ trip_id: tripId, currency: rateCurrency, rate_to_base: rate, source: 'manual', recorded_by: myId, recorded_at: new Date().toISOString() });
              toast('匯率已儲存', 'success');
            }
            catch (error) {
              if (isSessionChangedError(error))
                return;
              toast((error as Error).message, 'error');
            }
          }}
        >
          <label>匯率幣別<select
            aria-label="匯率幣別"
            className={field}
            value={rateCurrency}
            onChange={e => setRateCurrency(e.target.value as Currency)}
          >
            {Object.keys(currencyExponents).filter(c => c !== base).map(c => <option key={c}>
              {c}
            </option>)}
          </select></label>
          <label>手動匯率<input
            aria-label="手動匯率"
            className={field}
            inputMode="decimal"
            value={rate}
            onChange={e => setRate(e.target.value)}
            required
          /></label>
          <button className={button} disabled={settings.saveRate.isPending}>儲存匯率</button>
        </form>}
      </section>
    </Disclosure>
    <Disclosure
      className="expense-tools"
      summary="分類預算與比較"
      icon={<ChartNoAxesColumnIncreasing aria-hidden="true" />}
    >
      <section className="space-y-3" aria-label="分類預算">
        <label>比較範圍<select className={field} value={budgetScope} onChange={e => setBudgetScope(e.target.value)}>
          <option value="">全旅程</option>
          {members.map(m => <option key={m.id} value={m.id}>
            {m.nickname}
          </option>)}
        </select></label>
        {summary.filter(r => r.actual.length || r.planned.length || budgets.some(b => b.category === r.category && b.custom_label === (r.customLabel ?? ''))).map(r => <div key={`${r.category}:${r.customLabel}`} className="expense-budget">
          <p className="font-bold">
            {categoryLabels[r.category]}
            {r.customLabel}
          </p>
          <p>預估 {joined(r.planned)} · 實支 {joined(r.actual)}</p>
          <p>預算減實支 {joined(r.budgetRemaining)} · 預估減實支 {joined(r.estimateMinusActual)}</p>
          {r.budgetRemaining.map(remaining => {
            const actual = BigInt(r.actual.find(a => a.currency === remaining.currency)?.amountMinor ?? 0);
            const limit = actual + BigInt(remaining.amountMinor);
            if (limit <= BigInt(0))
              return null;
            const percent = Math.max(0, Math.min(100, Number(actual * BigInt(10000) / limit) / 100));
            return <div key={remaining.currency}>
              <p className="ui-muted">{remaining.currency} · 已用 {percent}%</p>
              <div
                className="ui-progress"
                role="progressbar"
                aria-label={`${categoryLabels[r.category]} ${remaining.currency} 預算使用率`}
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <i style={{ width: `${percent}%` }} />
              </div>
            </div>;
          })}
          {r.hasUnknown && <p>個人分攤資料待確認</p>}
        </div>)}
        {canEdit && <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const value = fromDecimal(limit, budgetCurrency);
              if (BigInt(value.amountMinor) < BigInt(0) || (category === 'custom' && !customLabel.trim()))
                throw new Error('請填寫有效預算與自訂分類');
              await settings.saveBudget.mutateAsync({ trip_id: tripId, category, custom_label: category === 'custom' ? customLabel.trim() : '', scope: scopeMember ? 'person' : 'trip', member_id: scopeMember, currency: budgetCurrency, amount_minor: value.amountMinor });
              toast('預算已儲存', 'success');
            }
            catch (error) {
              if (isSessionChangedError(error))
                return;
              toast((error as Error).message, 'error');
            }
          }}
        >
          <label>預算分類<select
            aria-label="預算分類"
            className={field}
            value={category}
            onChange={e => setCategory(e.target.value as BudgetCategory)}
          >
            {Object.entries(categoryLabels).map(([c, label]) => <option key={c} value={c}>
              {label}
            </option>)}
          </select></label>
          {category === 'custom' && <label>自訂分類名稱<input
            className={field}
            value={customLabel}
            onChange={e => setCustomLabel(e.target.value)}
            required
          /></label>}
          <label>預算範圍<select
            aria-label="預算範圍"
            className={field}
            value={scopeMember}
            onChange={e => setScopeMember(e.target.value)}
          >
            <option value="">全旅程</option>
            {members.map(m => <option key={m.id} value={m.id}>
              {m.nickname}
            </option>)}
          </select></label>
          <label>預算幣別<select
            aria-label="預算幣別"
            className={field}
            value={budgetCurrency}
            onChange={e => setBudgetCurrency(e.target.value as Currency)}
          >
            {Object.keys(currencyExponents).map(c => <option key={c}>
              {c}
            </option>)}
          </select></label>
          <label>預算金額<input
            aria-label="預算金額"
            className={field}
            inputMode="decimal"
            value={limit}
            onChange={e => setLimit(e.target.value)}
            required
          /></label>
          <button className={button} disabled={settings.saveBudget.isPending}>儲存預算</button>
        </form>}
      </section>
    </Disclosure>
  </>;
}
