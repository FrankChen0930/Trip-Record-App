'use client';
import { Payments } from './Payments';
import { Copy, LockKeyhole } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useState } from 'react';
import Modal from '@/components/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useTravel, useTravelPrivate, useTravelSave } from './hooks';
import { travelApi } from './api';
import { safeTravelUrl } from './selection';
import { bookingPrice, decimalPrice, displayPrice } from './pricing';
import type { RefType, PrivateDetails } from './types';
export function TravelDetails({ kind, id, title, tripId, onClose }: {
  kind: RefType;
  id: string;
  title: string;
  tripId: string;
  onClose: () => void;
}) {
  const query = useTravelPrivate(kind, id), { myId } = useCurrentMember();
  const travel = useTravel(tripId);
  const reference = kind === 'wallet_item' ? travel.data?.wallet.find(w => w.id === id) : null;
  const related = useTravelPrivate(reference?.ref_type ?? 'wallet_item', reference?.ref_id ?? null);
  const [edit, setEdit] = useState(false);
  const mine = query.data?.find(d => d.owner_member_id === myId);
  const save = useTravelSave(async (form: FormData, operation) => {
    const text = (name: string) => String(form.get(name) || '') || null;
    const price = bookingPrice(String(form.get('amount') || ''), String(form.get('currency') || ''));
    const sharedWith = mine?.shared_with ?? [];
    const payload = { owner_member_id: myId!, ref_type: kind, ref_id: id, booking_code: text('booking_code'), e_ticket_no: text('e_ticket_no'), seat: text('seat'), baggage: text('baggage'), price_minor: price.price_minor, currency: price.currency, platform: text('platform'), file_path: mine?.file_path ?? null, ticket_url: text('ticket_url'), shared_with: sharedWith };
    if (payload.ticket_url && !safeTravelUrl(payload.ticket_url))
      throw new Error('請填寫有效的網頁連結');
    return mine ? travelApi.update('booking_private_details', mine.id, mine.version, payload, operation) : travelApi.create('booking_private_details', payload, operation);
  });
  return <Modal isOpen onClose={onClose} title={title}>
    <div className="travel-details">
      <div className="travel-private-banner">
        <LockKeyhole aria-hidden="true" />
        <p>此處只顯示自己的私人票夾，票碼需主動顯示。</p>
      </div>
      <Payments tripId={tripId} kind={kind} id={id} />
      {query.isPending ? <p role="status">載入私人資料中…</p> : query.isError ? <p role="alert">私人資料載入失敗 <Button onClick={() => query.refetch()}>重試</Button></p> : <>
        {!mine && <p>尚無可讀取的私人資料。</p>}
        {query.data?.filter(detail=>detail.owner_member_id===myId).map(detail => <PrivateView key={detail.id} detail={detail} />)}
        {!!reference?.ref_id && <div className="my-3">
          <h3 className="font-bold">自己在關聯訂單的私人資料</h3>
          {related.isError ? <p role="alert">關聯私人資料載入失敗</p> : related.data?.filter(detail=>detail.owner_member_id===myId).map(detail => <PrivateView key={detail.id} detail={detail} />)}
        </div>}
        <Button variant="secondary" onClick={() => setEdit(!edit)}>編輯自己的私人資料</Button>
        {edit && <form
          className="travel-form mt-4"
          onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(new FormData(e.currentTarget)).then(() => setEdit(false)).catch(() => { }); }}
        >
          <h3 className="font-bold">僅自己可見</h3>
          {(['booking_code', 'e_ticket_no', 'seat', 'baggage', 'platform', 'ticket_url'] as const).map((name, i) => <label className="block" key={name}>
            {['訂位代碼', '電子機票號', '座位', '行李', '購買平台', '票券網址'][i]}
            <Input name={name} defaultValue={mine?.[name] ?? ''} />
          </label>)}
          <label className="block">原幣金額<Input
            name="amount"
            inputMode="decimal"
            defaultValue={decimalPrice(mine?.price_minor, mine?.currency)}
          /></label>
          <label className="block">幣別<select name="currency" className="travel-select" defaultValue={mine?.currency ?? 'KRW'}>
            {['KRW', 'TWD', 'JPY', 'USD', 'EUR'].map(c => <option key={c}>
              {c}
            </option>)}
          </select></label>
          {save.isError && <p role="alert">
            {save.error.message}
          </p>}
          <div className="travel-save">
            <Button type="submit" busy={save.isPending}>儲存私人資料</Button>
          </div>
        </form>}
      </>}
      <Button className="mt-4" variant="ghost" onClick={onClose}>關閉</Button>
    </div>
  </Modal>;
}
function PrivateView({ detail }: {
  detail: PrivateDetails;
}) {
  const url = safeTravelUrl(detail.ticket_url) || safeTravelUrl(detail.file_path);
  const [revealed, setRevealed] = useState(false);
  const { toast } = useToast();
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast('已複製', 'success');
    }
    catch {
      toast('無法複製，請選取文字複製', 'error');
    }
  };
  return <div className="travel-private-view">
    {url && <a className="ui-btn travel-document" href={url} target="_blank" rel="noreferrer">開啟文件</a>}
    {(detail.booking_code || detail.e_ticket_no) && <Button variant="secondary" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>{revealed ? '隱藏票碼' : '顯示票碼'}</Button>}
    {!url && !detail.booking_code && !detail.e_ticket_no && <p className="ui-muted">尚無可開啟的文件或票碼。</p>}
    <dl className="travel-private-fields">
    {([['訂位代碼', detail.booking_code], ['電子機票號', detail.e_ticket_no], ['座位', detail.seat], ['行李', detail.baggage], ['平台', detail.platform]]).map(([label, value]) => value && (revealed || (label !== '訂位代碼' && label !== '電子機票號')) ? <div key={label}>
      <dt className="text-sm">
        {label}
      </dt>
      <dd>
        <span>
          {value}
        </span>
        <button
          type="button"
          className="ui-icon-btn"
          aria-label={`複製${label}`}
          onClick={() => void copy(value)}
        >
          <Copy aria-hidden="true" />
        </button>
      </dd>
    </div> : null)}
    {detail.price_minor !== null && <div>
      <dt>原幣金額</dt>
      <dd>
        {displayPrice(detail.price_minor, detail.currency)}
        {detail.currency}
      </dd>
    </div>}
  </dl></div>;
}
