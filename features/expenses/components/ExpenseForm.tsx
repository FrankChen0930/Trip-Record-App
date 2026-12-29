import type { Dispatch, FormEvent, KeyboardEvent, SetStateAction } from 'react';
import { ArrowLeftRight, BedDouble, Check, CircleEllipsis, Pencil, Plane, ShoppingBag, Ticket, TrainFront, Utensils } from 'lucide-react';
import { Avatar, Bubble, Disclosure } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import { currencyExponents, fromDecimal, splitEqual, subtract } from '@/lib/domain/money';
import type { Currency } from '@/lib/domain/money';
import type { BudgetCategory } from '@/lib/domain/budget';
import type { Expense, Member } from '@/lib/types';
import { amountStep } from '../payload';
import { ConvertedAmount } from '../CurrencyPanel';
import { categoryLabels, formatMoney, kindLabels, type FxRate } from '../currency';
type Setter<T> = Dispatch<SetStateAction<T>>;
export const expenseIcons = { flights: Plane, lodging: BedDouble, food: Utensils, transport: TrainFront, tickets: Ticket, shopping: ShoppingBag, other: CircleEllipsis, custom: Pencil };
function moveRadio(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))
    return;
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const index = radios.indexOf(event.target as HTMLButtonElement);
  if (index < 0 || !radios.length)
    return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? radios.length - 1 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + radios.length) % radios.length;
  radios[next].focus();
  radios[next].click();
}
export function ExpenseForm({ amount, setAmount, item, setItem, currency, setCurrency, baseCurrency, destinationCurrency, tripCurrencies, rates, category, setCategory, kind, setKind, customLabel, setCustomLabel, members, memberKey, memberName, payer, setPayer, selectedFriends, setSelectedFriends, splitType, setSplitType, splitDetails, setSplitDetails, busy, disabled, onSubmit, onClose }: {
  amount: string;
  setAmount: Setter<string>;
  item: string;
  setItem: Setter<string>;
  currency: Currency;
  setCurrency: Setter<Currency>;
  baseCurrency: string;
  destinationCurrency?: string;
  tripCurrencies: Currency[];
  rates: FxRate[];
  category: BudgetCategory;
  setCategory: Setter<BudgetCategory>;
  kind: NonNullable<Expense['kind']>;
  setKind: Setter<NonNullable<Expense['kind']>>;
  customLabel: string;
  setCustomLabel: Setter<string>;
  members: Member[];
  memberKey: (m: Member) => string;
  memberName: (key: string) => string;
  payer: string;
  setPayer: Setter<string | null>;
  selectedFriends: string[];
  setSelectedFriends: Setter<string[] | null>;
  splitType: 'equal' | 'custom';
  setSplitType: Setter<'equal' | 'custom'>;
  splitDetails: Record<string, string>;
  setSplitDetails: Setter<Record<string, string>>;
  busy: boolean;
  disabled: boolean;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}) {
  const code = MULTI_CURRENCY ? currency : 'TWD';
  let preview = '', remaining = '';
  try {
    if (amount && selectedFriends.length) {
      const total = fromDecimal(amount, code);
      if (splitType === 'equal') {
        preview = MULTI_CURRENCY ? `每人約 ${formatMoney(splitEqual(total, selectedFriends)[0].money)}` : `每人約 TWD ${(Number(amount) / selectedFriends.length).toFixed(2)}`;
      }
      else {
        const allocated = selectedFriends.reduce((sum, id) => sum + BigInt(fromDecimal(splitDetails[id] || '0', code).amountMinor), BigInt(0));
        remaining = `尚差 ${formatMoney(subtract(total, { currency: code, amountMinor: allocated.toString() }))}`;
      }
    }
  }
  catch {
    preview = '請核對金額與小數位';
  }
  const quick = [...new Set([baseCurrency, destinationCurrency, ...tripCurrencies])].filter((c): c is Currency => !!c && Object.hasOwn(currencyExponents, c));
  return <form className="expense-form" onSubmit={onSubmit}>
    <div className="expense-amount-entry">
      <label className="ui-field">金額 ({code})<input
        className="ui-input ui-num"
        aria-label={`金額 (${code})`}
        type="number"
        inputMode="decimal"
        min={MULTI_CURRENCY ? '0' : undefined}
        step={MULTI_CURRENCY ? amountStep(currency) : undefined}
        required
        placeholder="0"
        value={amount}
        onChange={e => setAmount(e.target.value)}
      /></label>
      {MULTI_CURRENCY && <label className="ui-field expense-other-currency">其他幣別<select
        aria-label="支出幣別"
        className="ui-input"
        value={currency}
        onChange={e => setCurrency(e.target.value as Currency)}
      >
        {Object.keys(currencyExponents).map(c => <option key={c}>
          {c}
        </option>)}
      </select></label>}
    </div>
    {MULTI_CURRENCY && <div
      className="ui-chips"
      onKeyDown={moveRadio}
      role="radiogroup"
      aria-label="常用幣別"
    >
      {quick.map(c => <button
        key={c}
        type="button"
        role="radio"
        aria-checked={currency === c}
        className="ui-chip"
        onClick={() => setCurrency(c)}
      >
        {currency === c && <Check aria-hidden="true" />}
        {c}
      </button>)}
    </div>}
    {MULTI_CURRENCY && amount && (() => {
      try {
        return <p className="ui-muted">
          <ConvertedAmount
            amount={{ amount: Number(amount), amount_minor: fromDecimal(amount, currency).amountMinor, currency } as Expense}
            base={baseCurrency as Currency}
            rates={rates}
          />
        </p>;
      }
      catch {
        return <p role="alert">金額小數位不符合幣別</p>;
      }
    })()}
    <label className="ui-field">項目內容<input
      className="ui-input"
      required
      placeholder="例如：晚餐、油錢"
      value={item}
      onChange={e => setItem(e.target.value)}
    /></label>
    <fieldset>
      <legend>代墊成員</legend>
      <div
        className="ui-chips"
        data-wrap
        onKeyDown={moveRadio}
        role="radiogroup"
        aria-label="代墊成員"
      >
        {members.map(m => <button
          type="button"
          role="radio"
          aria-checked={payer === memberKey(m)}
          className="ui-chip"
          key={m.id}
          onClick={() => setPayer(memberKey(m))}
        >
          <Avatar id={m.id} name={m.nickname} size={26} />
          {m.nickname}
          {payer === memberKey(m) && <Check aria-hidden="true" />}
        </button>)}
      </div>
    </fieldset>
    <fieldset>
      <legend>分攤對象</legend>
      <div className="expense-split-tools">
        <div className="ui-segment">
          {(['equal', 'custom'] as const).map((value, i) => <button
            type="button"
            aria-pressed={splitType === value}
            key={value}
            onClick={() => setSplitType(value)}
          >
            {['均分', '自訂'][i]}
          </button>)}
        </div>
        <Button type="button" variant="ghost" onClick={() => setSelectedFriends(members.map(memberKey))}>全選</Button>
        <Button type="button" variant="ghost" onClick={() => setSelectedFriends([])}>全不選</Button>
      </div>
      <div className="ui-chips" data-wrap>
        {members.map(m => <button
          type="button"
          aria-pressed={selectedFriends.includes(memberKey(m))}
          className="ui-chip"
          key={m.id}
          onClick={() => setSelectedFriends(selectedFriends.includes(memberKey(m)) ? selectedFriends.filter(f => f !== memberKey(m)) : [...selectedFriends, memberKey(m)])}
        >
          <Avatar id={m.id} name={m.nickname} size={26} />
          {m.nickname}
          {selectedFriends.includes(memberKey(m)) && <Check aria-hidden="true" />}
        </button>)}
      </div>
      <p className="expense-share-preview ui-num" aria-live="polite">
        {preview || remaining}
      </p>
      {splitType === 'custom' && selectedFriends.length > 0 && <div className="expense-custom-split">
        <h4>輸入各自分攤金額</h4>
        {selectedFriends.map(friend => <label className="expense-custom-row" key={friend}>
          <span>
            {memberName(friend)}
          </span>
          <input
            className="ui-input ui-num"
            aria-label={`${memberName(friend)} 分攤金額`}
            type="number"
            inputMode="decimal"
            min={MULTI_CURRENCY ? '0' : undefined}
            step={MULTI_CURRENCY ? amountStep(currency) : undefined}
            placeholder="0"
            value={splitDetails[friend] || ''}
            onChange={e => setSplitDetails({ ...splitDetails, [friend]: e.target.value })}
          />
        </label>)}
        <p>目前總分攤：{selectedFriends.reduce((sum, id) => sum + Number(splitDetails[id] || 0), 0)} / {amount || 0} {code}</p>
      </div>}
    </fieldset>
    <Disclosure summary={`分類與費用類型 · ${categoryLabels[category]} · ${kindLabels[kind]}`} open={category==='custom' || kind!=='actual' || undefined}>
    {MULTI_CURRENCY && <>
      <fieldset>
        <legend>支出分類</legend>
        <div
          className="expense-category-grid"
          onKeyDown={moveRadio}
          role="radiogroup"
          aria-label="支出分類"
        >
          {Object.entries(categoryLabels).map(([key, label]) => {
            const Icon = expenseIcons[key as BudgetCategory];
            return <button
              className="expense-category"
              type="button"
              role="radio"
              aria-checked={category === key}
              key={key}
              onClick={() => setCategory(key as BudgetCategory)}
            >
              <Bubble tint={category === key ? 'c' : 'a'}>
                <Icon />
              </Bubble>
              {label}
              {category === key && <Check aria-hidden="true" size={16} className="expense-category-check" />}
            </button>;
          })}
        </div>
      </fieldset>
      {category === 'custom' && <label className="ui-field">自訂分類名稱<input
        className="ui-input"
        value={customLabel}
        onChange={e => setCustomLabel(e.target.value)}
        required
      /></label>}
    </>}
    {MULTI_CURRENCY && <fieldset>
      <legend><ArrowLeftRight aria-hidden="true" size={18} />費用類型</legend>
      <div
        className="ui-segment"
        onKeyDown={moveRadio}
        role="radiogroup"
        aria-label="費用類型"
      >
        {Object.entries(kindLabels).map(([key, label]) => <button
          type="button"
          key={key}
          role="radio"
          aria-checked={kind === key}
          onClick={() => setKind(key as typeof kind)}
        >
          {label}
        </button>)}
      </div>
    </fieldset>}
    </Disclosure>
    <div className="expense-form-footer">
      <Button type="button" variant="secondary" onClick={onClose}>取消</Button>
      <Button type="submit" busy={busy} disabled={disabled}>儲存</Button>
    </div>
  </form>;
}
