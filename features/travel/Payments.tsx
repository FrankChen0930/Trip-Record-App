'use client';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { useTravelSave } from './hooks';
import { travelApi } from './api';
import { bookingPrice, displayPrice } from './pricing';
import { paymentTotals, type PaymentEvent } from './payments';
import type { RefType } from './types';
type Props = {
  tripId: string;
  kind: RefType;
  id: string;
};
export function Payments(props: Props) {
  if (!MULTI_CURRENCY)
    return <p className="text-sm">訂單付款需啟用多幣別帳務。</p>;
  return <EnabledPayments {...props} />;
}
function EnabledPayments({ tripId, kind, id }: Props) {
  const { myId } = useCurrentMember();
  const { data: members } = useTripMembers(tripId);
  const [eventId, setEventId] = useState(() => crypto.randomUUID());
  const query = useQuery({
    queryKey: ['travel', myId, 'payments', id], queryFn: async () => {
      const { data, error } = await supabase.from('booking_payment_events').select('*').eq('trip_id', tripId).eq('ref_type', kind).eq('ref_id', id).order('created_at');
      if (error)
        throw new Error(error.message);
      return data as PaymentEvent[];
    }
  });
  const record = useTravelSave(async (form: FormData, operation) => {
    const currency = String(form.get('currency')), amount = bookingPrice(String(form.get('amount')), currency), total = bookingPrice(String(form.get('total')), currency);
    const rawRate = String(form.get('fx') ?? '').trim(), rate = rawRate ? Number(rawRate) : null;
    if (amount.price_minor === null || total.price_minor === null || (rate !== null && (!Number.isFinite(rate) || rate <= 0)))
      throw new Error('請核對總價、付款金額與手動匯率');
    await travelApi.recordPayment({ p_event: eventId, p_trip: tripId, p_ref_type: kind, p_ref_id: id, p_phase: String(form.get('phase')), p_amount: amount.price_minor, p_currency: currency, p_total: total.price_minor, p_payer: String(form.get('payer')), p_participants: form.getAll('participant').map(String), p_fx: rate }, operation);
    operation.assert();
    setEventId(crypto.randomUUID());
  });
  const decide = useTravelSave(async (input: {
    id: string;
    decision: 'accept' | 'later' | 'reject';
  }, operation) => travelApi.decidePayment(input.id, input.decision, operation));
  return <section className="space-y-3" aria-label="訂單付款">
    <h3 className="font-bold">訂單付款</h3>
    {query.isError ? <p role="alert">付款載入失敗<Button onClick={() => query.refetch()}>重試</Button></p> : paymentTotals(query.data ?? []).map(t => <Card key={t.currency} className="travel-payment-card">
      <p>{t.currency} 總價 {displayPrice(t.total, t.currency)} · 已付 {displayPrice(t.paid, t.currency)}</p>
      <p>待付 {displayPrice(t.pending, t.currency)} · 實支 {displayPrice(t.actual, t.currency)}</p>
      <p className="text-sm">分幣顯示；實支已在帳務，不與已付重複加總。</p>
    </Card>)}
    {query.data?.map(e => <Card key={e.id}>
      <p className="travel-payment-total">{e.phase === 'deposit' ? '訂金' : '尾款'} {e.currency} {displayPrice(e.amount_minor, e.currency)} · {e.decision === 'accept' ? '已入帳' : e.decision === 'reject' ? '拒絕入帳' : '稍後處理'}</p>
      {e.fx_rate_to_base && <p>手動匯率快照 {e.fx_rate_to_base} · {e.fx_recorded_at}</p>}
      {e.created_by === myId && <div className="flex flex-wrap gap-2">
        <span>記入帳務？</span>
        {(['accept', 'later', 'reject'] as const).map((decision, i) => <Button
          key={decision}
          size="sm"
          variant={decision === 'accept' ? 'primary' : 'ghost'}
          busy={decide.isPending && decide.variables?.id === e.id && decide.variables?.decision === decision}
          disabled={decide.isPending || (e.decision === 'accept' && decision !== 'accept')}
          onClick={() => decide.mutate({ id: e.id, decision })}
        >
          {['接受', '稍後', '拒絕'][i]}
        </Button>)}
      </div>}
    </Card>)}
    <details className="ui-disclosure">
      <summary>新增付款事件</summary>
      <form
        className="travel-form mt-3"
        onSubmit={e => { e.preventDefault(); record.mutate(new FormData(e.currentTarget)); }}
      >
        <label className="block">付款階段<select name="phase" className="travel-select">
          <option value="deposit">訂金</option>
          <option value="balance">尾款</option>
        </select></label>
        <label className="block">付款幣別<select name="currency" className="travel-select">
          <option>KRW</option>
          <option>TWD</option>
        </select></label>
        <label className="block">訂單原幣總價<Input name="total" inputMode="decimal" required /></label>
        <label className="block">本次原幣付款<Input name="amount" inputMode="decimal" required /></label>
        <label className="block">付款人<select name="payer" className="travel-select" defaultValue={myId ?? ''}>
          {members.map(m => <option key={m.id} value={m.id}>
            {m.nickname}
          </option>)}
        </select></label>
        <fieldset>
          <legend>均分成員（含未綁定成員）</legend>
          {members.map(m => <label className="block py-2" key={m.id}>
            <input
              type="checkbox"
              name="participant"
              value={m.id}
              defaultChecked
            />
            {m.nickname}
          </label>)}
        </fieldset>
        <label className="block">手動匯率（1 原幣 → 結算幣別，可略過）<Input name="fx" inputMode="decimal" /></label>
        <Button type="submit" busy={record.isPending}>儲存付款</Button>
      </form>
    </details>
    {(record.error || decide.error) && <p role="alert">
      {(record.error || decide.error)?.message}
    </p>}
  </section>;
}
