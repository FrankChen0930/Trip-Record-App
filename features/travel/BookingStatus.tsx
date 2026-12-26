import { Check, Clock3 } from 'lucide-react';
import { statusLabels, type Wallet } from './types';
type Status = Pick<Wallet, 'reservation_status' | 'payment_status' | 'ticket_status'>;
export function BookingStatus({ reservation_status, payment_status, ticket_status }: Status) {
  return <div className="travel-status-chips">
    {[reservation_status, payment_status, ticket_status].map(value => {
      const done = ['reserved', 'paid', 'received', 'used'].includes(value);
      const Icon = done ? Check : Clock3;
      return <span key={value} data-done={done}>
        <Icon aria-hidden="true" size={14} />
        {statusLabels[value]}
      </span>;
    })}
  </div>;
}
