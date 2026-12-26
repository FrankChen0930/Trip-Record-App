import { ArrowDownLeft, ArrowUpRight, Check, Clock3 } from 'lucide-react';
export function BalancePill({ value, amount, unknown = false }: {
  value: number | bigint | undefined;
  amount: string;
  unknown?: boolean;
}) {
  const tone = unknown || value === undefined ? 'unknown' : value > 0 ? 'receive' : value < 0 ? 'owe' : 'settled';
  const Icon = tone === 'receive' ? ArrowDownLeft : tone === 'owe' ? ArrowUpRight : tone === 'settled' ? Check : Clock3;
  const label = tone === 'receive' ? `你可收回 ${amount}` : tone === 'owe' ? `你應付 ${amount}` : tone === 'settled' ? '已結清' : '餘額待確認';
  return <span className="expense-my-balance" data-tone={tone} aria-label={`我的餘額：${label}`}>
    <Icon aria-hidden="true" size={18} />
    {label}
  </span>;
}
