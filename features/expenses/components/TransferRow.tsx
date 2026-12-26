import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Avatar } from '@/components/ui';
export function TransferRow({ from, to, amount, action }: {
  from: {
    id: string;
    name: string;
  };
  to: {
    id: string;
    name: string;
  };
  amount: ReactNode;
  action?: ReactNode;
}) {
  return <div className="expense-transfer">
    <div className="expense-transfer-people">
      <Avatar id={from.id} name={from.name} size={30} />
      <ArrowRight aria-hidden="true" size={18} />
      <Avatar id={to.id} name={to.name} size={30} />
    </div>
    <p className="expense-transfer-caption">{from.name} 付給 {to.name}</p>
    <strong className="expense-transfer-amount ui-num">
      {amount}
    </strong>
    {action && <div className="expense-transfer-action">
      {action}
    </div>}
  </div>;
}
