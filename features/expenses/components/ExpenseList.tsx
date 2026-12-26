import { Copy, Edit2, Receipt, Trash2 } from 'lucide-react';
import { Avatar, AvatarStack, Bubble, Disclosure, EmptyState } from '@/components/ui';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import { membershipEnabled } from '@/features/management/hooks';
import { ExpenseSkeleton } from '@/components/Skeleton';
import type { Expense } from '@/lib/types';
import type { Currency } from '@/lib/domain/money';
import { ConvertedAmount } from '../CurrencyPanel';
import { kindLabels, type FxRate } from '../currency';
import { expenseIcons } from './ExpenseForm';
export function ExpenseList({ expenses, loading, memberName, base, rates, locked, myId, onEdit, onCopy, onDelete }: {
  expenses: Expense[];
  loading: boolean;
  memberName: (id: string) => string;
  base: Currency;
  rates: FxRate[];
  locked: boolean;
  myId: string | null;
  onEdit: (e: Expense) => void;
  onCopy: (e: Expense) => void;
  onDelete: (id: string) => void;
}) {
  const today = new Date(), yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const day = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const groups = new Map<string, Expense[]>();
  for (const exp of expenses) {
    const date = new Date(exp.created_at);
    const label = day(date) === day(today) ? '今天' : day(date) === day(yesterday) ? '昨天' : `${date.getMonth() + 1}/${date.getDate()}`;
    const key = `${date.getFullYear()}-${label}`;
    groups.set(key, [...(groups.get(key) ?? []), exp]);
  }
  if (loading)
    return <ExpenseSkeleton />;
  if (!expenses.length)
    return <EmptyState place="food" title="還沒有支出紀錄">按「記一筆」，一起分攤旅途的美好。</EmptyState>;
  return <div className="expense-date-groups">
    {[...groups].map(([key, rows]) => <section key={key}>
      <h3 className="expense-date">
        {key.slice(5)}
      </h3>
      {rows.map(exp => {
        const Icon = exp.is_transfer ? Receipt : expenseIcons[exp.category ?? 'other'] ?? expenseIcons.other;
        const names = exp.participants.map(memberName).join('、');
        return <div key={exp.id} className="expense-row group">
          <Bubble tint={exp.is_transfer ? 'c' : 'b'}>
            <Icon />
          </Bubble>
          <h4 className="expense-row-title">
            {exp.item_name}
          </h4>
          <div className="expense-row-amount ui-num">
            {MULTI_CURRENCY ? <ConvertedAmount
              compact
              amount={exp}
              base={base}
              rates={rates}
            /> : <strong>${Number(exp.amount).toFixed(0)}</strong>}
            {exp.is_transfer ? <small>還款</small> : MULTI_CURRENCY && exp.kind && exp.kind !== 'actual' && <small>
              {kindLabels[exp.kind]}
            </small>}
          </div>
          <div className="expense-payer">
            <Avatar id={exp.payer} name={memberName(exp.payer)} size={24} />
            <span>
              {`${memberName(exp.payer)} ${exp.is_transfer ? '還款' : '先付'}`}
            </span>
          </div>
          <div className="expense-participants" title={names}>
            <AvatarStack people={exp.participants.map(id => ({ id, name: memberName(id) }))} size={25} />
            <span>{exp.participants.length} 人{exp.is_transfer ? '還款' : exp.split_type === 'custom' ? '分攤' : '平分'}</span>
          </div>
          <Disclosure summary="更多" className="expense-row-more">
            <p className="ui-muted">
              {exp.is_transfer ? '還給：' : '參與：'}
              {names}
            </p>
            {exp.split_type === 'custom' && !exp.is_transfer && exp.split_details && <p className="ui-muted">自訂分攤：{Object.entries(exp.split_details).filter(([, v]) => Number(v) > 0).map(([name, v]) => `${memberName(name)} ${MULTI_CURRENCY ? (exp.currency ?? 'TWD') + ' ' + Number(v) : '$' + Number(v).toFixed(0)}`).join('・')}</p>}
            <div className="expense-row-actions">
              {(!membershipEnabled || exp.created_by === myId) && <button
                className="ui-icon-btn"
                title="編輯"
                disabled={locked}
                onClick={() => onEdit(exp)}
              >
                <Edit2 aria-hidden="true" />
              </button>}
              <button
                className="ui-icon-btn"
                title="複製"
                disabled={locked}
                onClick={() => onCopy(exp)}
              >
                <Copy aria-hidden="true" />
              </button>
              {(!membershipEnabled || exp.created_by === myId) && <button
                className="ui-icon-btn"
                title="刪除"
                aria-label={`刪除支出 ${exp.item_name}`}
                disabled={locked}
                onClick={() => onDelete(exp.id)}
              >
                <Trash2 aria-hidden="true" />
              </button>}
            </div>
          </Disclosure>
        </div>;
      })}
    </section>)}
  </div>;
}
