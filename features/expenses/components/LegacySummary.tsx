import type { ReactNode } from 'react';
import { Receipt } from 'lucide-react';
import { Disclosure } from '@/components/ui';
import { membershipEnabled } from '@/features/management/hooks';
import type { Member, Expense } from '@/lib/types';
import { TransferRow } from './TransferRow';
import { BalancePill } from './BalancePill';
import type { SettleTransaction } from '../settle';
export function LegacySummary({ total, balances, balanceError, transactions, members, expenses, myId, locked, settling, memberKey, memberName, resolveKey, stableMemberIds, selectedLedgerMember, onSelectMember, onSettle, recent }: {
  recent?: ReactNode;
  total: number;
  balances: Record<string, number>;
  balanceError: string;
  transactions: SettleTransaction[];
  members: Member[];
  expenses: Expense[];
  myId: string | null;
  locked: boolean;
  settling: boolean;
  memberKey: (m: Member) => string;
  memberName: (key: string) => string;
  resolveKey: (key: string) => string;
  stableMemberIds: boolean;
  selectedLedgerMember: string;
  onSelectMember: (key: string) => void;
  onSettle: (from: string, to: string, amount: number) => void;
}) {
  const mine = members.find(m => m.id === myId);
  const balance = mine ? balances[memberKey(mine)] : undefined;
  const txs = expenses.filter(e => !e.is_transfer && ((stableMemberIds ? resolveKey(e.payer) : e.payer) === selectedLedgerMember || e.participants.some(key => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)));
  const paid = txs.filter(e => (stableMemberIds ? resolveKey(e.payer) : e.payer) === selectedLedgerMember).reduce((n, e) => n + Number(e.amount), 0);
  const share = (exp: Expense) => exp.split_type === 'custom' && exp.split_details ? Number(Object.entries(exp.split_details).find(([key]) => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember)?.[1] ?? 0) : exp.participants.some(key => (stableMemberIds ? resolveKey(key) : key) === selectedLedgerMember) ? Number(exp.amount) / exp.participants.length : 0;
  const owed = txs.reduce((n, e) => n + share(e), 0);
  const paidByPerson = new Map<string, number>();
  expenses.filter(e => !e.is_transfer).forEach(e => {
    const name = memberName(e.payer);
    paidByPerson.set(name, (paidByPerson.get(name) ?? 0) + Number(e.amount));
  });
  return <>
    <section className="ui-panel expense-stat expense-summary">
      <h2>實支總額</h2>
      <strong className="expense-stat-value ui-num"><small>新臺幣 · TWD</small>${total.toFixed(0)}</strong>
      <p className="ui-muted">{expenses.length} 筆紀錄 · {members.length} 位成員</p>
      <BalancePill
        value={balance === undefined || Math.abs(balance) >= 1 ? balance : 0}
        amount={`TWD ${Math.abs(balance ?? 0).toLocaleString('zh-TW', { maximumFractionDigits: 0 })}`}
        unknown={!!balanceError}
      />
    </section>
    {recent}
    <section className="ui-panel expense-settlement">
      <div className="ui-section-head">
        <h2>最佳結清路徑</h2>
      </div>
      {balanceError ? <p role="alert">{balanceError}結算暫停。</p> : transactions.length ? transactions.map((t, i) => <TransferRow
        key={i}
        from={{ id: t.from, name: memberName(t.from) }}
        to={{ id: t.to, name: memberName(t.to) }}
        amount={`$${t.amt.toFixed(0)}`}
        action={!locked && (!membershipEnabled || t.from === myId) && <button
          className="ui-btn ui-btn-soft"
          disabled={settling}
          onClick={() => onSettle(t.from, t.to, t.amt)}
        >清帳</button>}
      />) : <div className="ui-empty">
        <Receipt aria-hidden="true" />
        <p>目前帳目已平清</p>
      </div>}
    </section>
    {!!paidByPerson.size && <Disclosure className="expense-tools" summary="墊付比例">
      {[...paidByPerson].map(([name, amount]) => <div className="expense-budget" key={name}>
        <p><strong>
          {name}
        </strong> · TWD {amount.toFixed(0)} · {total ? (amount / total * 100).toFixed(0) : 0}%</p>
        <div className="ui-progress">
          <i style={{ width: `${total ? Math.max(0, Math.min(100, amount / total * 100)) : 0}%` }} />
        </div>
      </div>)}
    </Disclosure>}
    <Disclosure className="expense-tools" summary="個人花費紀錄">
      <label className="ui-field">查看成員<select
        aria-label="查看成員"
        className="ui-input"
        value={selectedLedgerMember}
        onChange={e => onSelectMember(e.target.value)}
      >
        <option value="">選擇成員...</option>
        {members.map(m => <option key={m.id} value={memberKey(m)}>
          {m.nickname}
        </option>)}
      </select></label>
      {selectedLedgerMember ? <div className="expense-breakdown">
        <div className="expense-breakdown-row">
          <b>
            {memberName(selectedLedgerMember)}
          </b>
          <span>總墊付<br />${paid.toFixed(0)}</span>
          <span>總分攤 (應付)<br />${owed.toFixed(0)}</span>
          <span>餘額<br />${(balances[selectedLedgerMember] ?? 0).toFixed(0)}</span>
        </div>
        {txs.map(exp => <div className="expense-breakdown-row" key={exp.id}>
          <b>
            {exp.item_name}
          </b>
          <span>
            {new Date(exp.created_at).toLocaleDateString('zh-TW')}
          </span>
          <span>
            {share(exp) > 0 && <>被分攤 ${share(exp).toFixed(0)}</>}
          </span>
          <span>
            {(stableMemberIds ? resolveKey(exp.payer) : exp.payer) === selectedLedgerMember && <>代墊 ${Number(exp.amount).toFixed(0)}</>}
          </span>
        </div>)}
        {!txs.length && <p>目前沒有相關花費紀錄</p>}
      </div> : <p>請選擇上方選單以查看個人帳本明細</p>}
    </Disclosure>
  </>;
}
