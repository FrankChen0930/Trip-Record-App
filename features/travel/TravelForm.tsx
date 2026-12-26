'use client';
import { LODGING_ALLOCATION, DETAILED_TRANSPORT } from '@/lib/featureFlags';
import { RoomFields, type RoomDraft } from './RoomFields';
import { validateRooms } from './lodging';
import { saveLodging } from './lodgingApi';
import { TransportForm } from './TransportForm';
import { useConfirm } from '@/components/ConfirmDialog';
import { confirmInSession } from '@/features/auth/sessionBoundary';
import { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { transportModes } from '@/lib/domain/travel';
import { isTimeZone } from '@/lib/domain/time';
import { travelApi } from './api';
import { useTravel, useTravelSave } from './hooks';
import { categories, statusLabels, type Flight, type Stay, type Transport, type Wallet } from './types';
import { instant, safeTravelUrl } from './selection';
import { bookingPrice, decimalPrice } from './pricing';
export type Kind = 'flight' | 'stay' | 'transport' | 'wallet';
export type Booking = Flight | Stay | Transport | Wallet;
export const kindLabels = { flight: '航班', stay: '住宿', transport: '交通', wallet: '票券' };
export const modeLabels = ['步行', '捷運／地鐵', '公車', '計程車', '叫車', '自駕', '機車', '單車', '機場快線', '列車', '高鐵', '客運', '渡輪', '包車', '租車', '未知'];
export function TravelForm({ kind, tripId, initial, memberIds, onSaved, onClose }: {
  kind: Kind;
  tripId: string;
  initial?: Booking;
  memberIds: string[];
  onSaved: (row: Booking) => void;
  onClose: () => void;
}) {
  const { myId } = useCurrentMember(), { data: members, error: membersError, isLoading: membersLoading } = useTripMembers(tripId);
  const travel = useTravel(tripId);
  const { confirm } = useConfirm();
  const [committed, setCommitted] = useState<Booking | undefined>(initial);
  const [rooms, setRooms] = useState<RoomDraft[]>(() => ((initial as Stay | undefined)?.rooms ?? []).map(r => ({ name: r.name, room_type: r.room_type, amount: decimalPrice(r.price_minor, (initial as Stay).currency), member_ids: r.member_ids })));
  const initialValue = (name: string) => initial && name in initial ? String((initial as unknown as Record<string, unknown>)[name] ?? '') : '';
  const save = useTravelSave(async (form: FormData, operation) => {
    const str = (key: string) => String(form.get(key) ?? '').trim();
    const nullable = (key: string) => str(key) || null;
    const time = (key: string, tz: string) => {
      const value = str(key); try {
        if (value)
          instant(value, tz);
      }
        catch {
          throw new Error('當地日期時間或時區無效，請核對日光節約時間');
        } return value || null;
    };
    const tz = str('tz') || 'Asia/Seoul';
    if (!isTimeZone(tz))
      throw new Error('請填寫有效的 IANA 時區，例如 Asia/Seoul');
    const base = { trip_id: tripId };
    const price = kind === 'stay' || kind === 'transport' ? bookingPrice(str('amount'), str('currency')) : null;
    let row: Booking;
    if (kind === 'flight') {
      const depTz = str('dep_tz'), arrTz = str('arr_tz');
      const dep = time('dep_local', depTz)!, arr = time('arr_local', arrTz)!;
      if (instant(arr, arrTz) < instant(dep, depTz))
        throw new Error('抵達時間不可早於出發時間');
      const input = { ...base, airline: nullable('airline'), flight_no: nullable('flight_no'), dep_airport: nullable('dep_airport'), arr_airport: nullable('arr_airport'), dep_terminal: nullable('dep_terminal'), arr_terminal: nullable('arr_terminal'), dep_local: dep, dep_tz: depTz, arr_local: arr, arr_tz: arrTz, cabin: nullable('cabin'), notes: nullable('notes'), created_by: (committed as Flight | undefined)?.created_by ?? myId! };
      row = await travelApi.saveBooking('flight', input, form.getAll('member').map(String), committed?.id ?? null, committed?.version ?? null, operation);
    }
    else if (kind === 'stay') {
      const checkIn = time('check_in_local', tz)!, checkOut = time('check_out_local', tz)!;
      if (checkOut <= checkIn)
        throw new Error('退房時間須晚於入住時間');
      if (str('map_url') && !safeTravelUrl(str('map_url')))
        throw new Error('請填寫有效的地圖連結');
      const cancel = str('free_cancel_until');
      if (cancel && (!/(?:Z|[+-]\d{2}:\d{2})$/.test(cancel) || !Number.isFinite(Date.parse(cancel))))
        throw new Error('取消期限須包含日期與時區，例如 2027-01-15T18:00:00+09:00');
      const input = { ...base, name: str('name'), address: nullable('address'), map_url: nullable('map_url'), check_in_local: checkIn, check_out_local: checkOut, tz, breakfast: form.has('breakfast'), notes: nullable('notes'), free_cancel_until: cancel || null, total_price_minor: price!.price_minor, currency: price!.currency };
      const memberIds = form.getAll('member').map(String);
      if (LODGING_ALLOCATION) {
        const allocation = rooms.map(r => ({ ...r, price_minor: bookingPrice(r.amount, str('currency')).price_minor ?? -1 })).map(({ name, room_type, price_minor, member_ids }) => ({ name, room_type, price_minor, member_ids }));
        validateRooms(allocation, memberIds, input.total_price_minor, input.currency);
        row = await saveLodging(input, memberIds, allocation, committed?.id ?? null, committed?.version ?? null, operation);
      }
      else
        row = await travelApi.saveBooking('stay', input, memberIds, committed?.id ?? null, committed?.version ?? null, operation);
    }
    else if (kind === 'transport') {
      const depTz = str('dep_tz'), arrTz = str('arr_tz');
      const dep = time('dep_local', depTz), arr = time('arr_local', arrTz);
      if (dep && arr && instant(arr, arrTz) < instant(dep, depTz))
        throw new Error('抵達時間不可早於出發時間');
      const input = { ...base, mode: str('mode') as Transport['mode'], operator: nullable('operator'), route_no: nullable('route_no'), from_station: nullable('from_station'), to_station: nullable('to_station'), dep_local: dep, arr_local: arr, dep_tz: dep ? depTz : null, arr_tz: arr ? arrTz : null, platform_exit: nullable('platform_exit'), price_minor: price!.price_minor, currency: price!.currency, status: str('status') as Transport['status'], verified_on: nullable('verified_on') };
      if (input.status === 'verified' && !input.verified_on)
        throw new Error('已查證的交通須填寫查證日期');
      row = committed ? await travelApi.update('transport_segments', committed.id, committed.version, input, operation) : await travelApi.create('transport_segments', input, operation);
    }
    else {
      const use = time('use_local', tz), previous = committed as Wallet | undefined;
      const [refType, refId] = str('reference').split(':');
      const input = { ...base, category: str('category') as Wallet['category'], title: str('title'), use_local: use, tz: use ? tz : null, ref_type: refId ? refType as Wallet['ref_type'] : null, ref_id: refId || null, reservation_status: str('reservation_status') as Wallet['reservation_status'], payment_status: str('payment_status') as Wallet['payment_status'], ticket_status: str('ticket_status') as Wallet['ticket_status'], created_by: previous?.created_by ?? myId! };
      if (input.reservation_status === 'cancelled' && previous?.reservation_status !== 'cancelled' && !await confirmInSession(() => confirm({ message: '取消此訂單？請核對相關固定行程與付款；既有支出會保留，不會自動刪帳。', confirmText: '仍要取消', danger: true })))
        throw new Error('尚未取消訂單');
      row = await travelApi.saveBooking('wallet', input, form.getAll('member').map(String), committed?.id ?? null, committed?.version ?? null, operation);
    }
    operation.assert();
    setCommitted(row);
    onSaved(row);
    return row;
  });
  const field = (name: string, label: string, type = 'text', required = false, defaultValue = '') => <label key={name} className="block text-sm">
    {label}
    <Input
      name={name}
      type={type}
      required={required}
      defaultValue={initialValue(name) || defaultValue}
    />
  </label>;
  const select = (name: string, label: string, values: Record<string, string>) => <label className="block text-sm">
    {label}
    <select
      aria-label={label}
      className="travel-select"
      name={name}
      defaultValue={initialValue(name) || Object.keys(values)[0]}
    >
      {Object.entries(values).map(([value, text]) => <option key={value} value={value}>
        {text}
      </option>)}
    </select>
  </label>;
  if (kind === 'transport' && DETAILED_TRANSPORT)
    return <TransportForm
      tripId={tripId}
      initial={initial as Transport | undefined}
      onSaved={onSaved}
      onClose={onClose}
    />;
  return <form
    className="travel-form"
    onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(new FormData(e.currentTarget)).catch(() => { }); }}
  >
    <h3 className="font-bold">
      {initial ? '編輯' : '新增'}
      {kindLabels[kind]}
    </h3>
    {kind === 'flight' ? <>
      <fieldset className="travel-field-group">
        <legend>航班資訊</legend>
        {field('airline', '航空公司')}
        {field('flight_no', '航班編號', 'text', true)}
        <div className="grid grid-cols-2 gap-3">
          {field('dep_airport', '出發機場')}
          {field('arr_airport', '抵達機場')}
          {field('dep_terminal', '出發航廈')}
          {field('arr_terminal', '抵達航廈')}
        </div>
        {field('cabin', '艙等')}
      </fieldset>
      <fieldset className="travel-field-group">
        <legend>出發</legend>
        {field('dep_local', '出發當地時間', 'datetime-local', true)}
        {field('dep_tz', '出發時區', 'text', true, 'Asia/Taipei')}
      </fieldset>
      <fieldset className="travel-field-group">
        <legend>抵達</legend>
        {field('arr_local', '抵達當地時間', 'datetime-local', true)}
        {field('arr_tz', '抵達時區', 'text', true, 'Asia/Seoul')}
      </fieldset>
    </> : kind === 'stay' ? <>
      <fieldset className="travel-field-group">
        <legend>住宿資訊</legend>
        {field('name', '住宿名稱', 'text', true)}
        {field('address', '當地地址')}
        {field('map_url', '地圖連結', 'url')}
      </fieldset>
      <fieldset className="travel-field-group">
        <legend>入住與退房</legend>
        {field('check_in_local', '入住當地時間', 'datetime-local', true)}
        {field('check_out_local', '退房當地時間', 'datetime-local', true)}
        <label className="block"><input type="checkbox" name="breakfast" defaultChecked={(initial as Stay)?.breakfast} /> 包含早餐</label>
      </fieldset>
    </> : kind === 'transport' ? <>
      {select('mode', '交通方式', Object.fromEntries(transportModes.map((mode, i) => [mode, modeLabels[i]])))}
      {field('operator', '營運商')}
      {field('route_no', '路線／班次')}
      {field('from_station', '起站')}
      {field('to_station', '迄站')}
      {field('dep_local', '出發當地時間', 'datetime-local')}
      {field('dep_tz', '出發時區', 'text', false, 'Asia/Seoul')}
      {field('arr_local', '抵達當地時間', 'datetime-local')}
      {field('arr_tz', '抵達時區', 'text', false, 'Asia/Seoul')}
      {field('platform_exit', '月台／出口')}
      {select('status', '時間可信度', { estimate: '估計', timetable: '時刻表', verified: '已查證' })}
      {field('verified_on', '查證日期', 'date')}
    </> : <>
      {field('title', '票券名稱', 'text', true)}
      {select('category', '票券類別', categories)}
      {field('use_local', '使用當地時間', 'datetime-local')}
      <label className="block text-sm">連結既有預訂<select
        aria-label="連結既有預訂"
        className="travel-select"
        name="reference"
        defaultValue={(initial as Wallet)?.ref_id ? `${(initial as Wallet).ref_type}:${(initial as Wallet).ref_id}` : ''}
      >
        <option value="">不連結</option>
        {travel.data?.flights.map(f => <option key={f.id} value={`flight_segment:${f.id}`}>航班 · {f.flight_no ?? f.dep_airport}</option>)}
        {travel.data?.stays.map(s => <option key={s.id} value={`lodging_stay:${s.id}`}>住宿 · {s.name}</option>)}
        {travel.data?.transports.map(t => <option key={t.id} value={`transport_segment:${t.id}`}>交通 · {t.route_no ?? t.from_station ?? t.mode}</option>)}
      </select></label>
      <fieldset className="travel-field-group">
        <legend>準備狀態</legend>
        {select('reservation_status', '預約狀態', { draft: statusLabels.draft, reserved: statusLabels.reserved, cancelled: statusLabels.cancelled })}
        {select('payment_status', '付款狀態', { unpaid: statusLabels.unpaid, partial: statusLabels.partial, paid: statusLabels.paid, refunded: statusLabels.refunded })}
        {select('ticket_status', '領取／使用狀態', { not_received: statusLabels.not_received, received: statusLabels.received, used: statusLabels.used })}
      </fieldset>
      <p className="text-sm">取消訂單後請確認相關行程與付款；不會自動刪除帳務。</p>
    </>}
    {(kind === 'stay' || kind === 'wallet') && field('tz', '當地時區', 'text', true, 'Asia/Seoul')}
    {(kind === 'stay' || kind === 'transport') && <details>
      <summary>費用{kind === 'stay' ? '與取消期限' : ''}</summary>
      <div className="space-y-3 mt-2">
        <label className="block text-sm">原幣金額<Input
          name="amount"
          inputMode="decimal"
          defaultValue={decimalPrice(kind === 'stay' ? (initial as Stay)?.total_price_minor : (initial as Transport)?.price_minor, (initial as Stay | Transport)?.currency)}
        /></label>
        {select('currency', '幣別', { KRW: '韓元 KRW', TWD: '新臺幣 TWD', JPY: '日圓 JPY', USD: '美元 USD', EUR: '歐元 EUR' })}
        {kind === 'stay' && field('free_cancel_until', '免費取消期限（含時區）')}
      </div>
    </details>}
    {(kind === 'flight' || kind === 'stay') && field('notes', '共用備註（請勿填寫密碼或票碼）')}
    {kind !== 'transport' && <fieldset className="space-y-2">
      <legend>適用成員（可新增、移除或更換）</legend>
      {membersError ? <p role="alert">成員載入失敗</p> : membersLoading ? <p role="status">載入成員中…</p> : members.map(m => <label className="block" key={m.id}>
        <input
          type="checkbox"
          name="member"
          value={m.id}
          defaultChecked={memberIds.includes(m.id) || (!initial && m.id === myId)}
        />
        {m.nickname}
      </label>)}
    </fieldset>}
    {kind === 'stay' && LODGING_ALLOCATION && <RoomFields rooms={rooms} onChange={setRooms} members={members} />}
    <div className="rounded-xl p-3 bg-[var(--color-surface-muted)]">
      <h4 className="font-bold">僅自己可見</h4>
      <p className="text-sm">儲存後點「私人資料」填寫訂位碼、座位與票券網址。</p>
    </div>
    {save.isError && <p role="alert">
      {save.error.message}
    </p>}
    <div className="travel-save">
      <Button type="submit" busy={save.isPending} disabled={!!membersError || membersLoading}>儲存{kindLabels[kind]}</Button>
      <Button type="button" variant="ghost" onClick={onClose}>取消</Button>
    </div>
  </form>;
}
