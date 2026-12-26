/** Format decimal strings without converting their integer part back to floating point. */
export function comparisonMoney(currency: string, amount: string) {
  const [whole, fraction = ''] = amount.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${grouped}${fraction && /[1-9]/.test(fraction) ? `.${fraction}` : ''}`;
}

export function differentPlanTime(
  item: { plan_id?: string | null; candidate_id?: string | null; day: number; start_time?: string | null },
  items: { plan_id?: string | null; candidate_id?: string | null; day: number; start_time?: string | null }[],
  official?: string | null,
) {
  if (!item.candidate_id) return null;
  const alternatives = items.filter(other => other.plan_id !== item.plan_id && other.candidate_id === item.candidate_id);
  const counterpart = alternatives.find(other => other.plan_id === official && other.day === item.day)
    ?? alternatives.find(other => other.plan_id === official)
    ?? alternatives.find(other => other.day === item.day)
    ?? alternatives[0];
  const before = counterpart?.start_time?.slice(0, 5) || '時間未定';
  const after = item.start_time?.slice(0, 5) || '時間未定';
  return counterpart && before !== after ? `時間不同 ${before} → ${after}` : null;
}
