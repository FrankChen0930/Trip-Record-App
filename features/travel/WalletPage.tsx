'use client';
import { airportCity } from './airports';
import { experienceNow } from '@/lib/uiux-clock';

import TripReturnLink from '@/features/itinerary/components/TripReturnLink';
import { bookingSharedItem, walletBookingVisible } from '@/features/travel-mates/booking-links';
import MatesPanel from '@/features/travel-mates/MatesPanel';
import { useMates } from '@/features/travel-mates/MatesProvider';
import { LodgingPanel } from './LodgingPanel';
import { LODGING_ALLOCATION, RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleRemove } from '@/features/recycle/api';
import { useTravelSave } from './hooks';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import BottomTabs from '@/components/BottomTabs';
import Modal from '@/components/Modal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { hotelChanges } from './payments';
import { useTravel } from './hooks';
import { travelEnabled, travelApi } from './api';
import { categories, statusLabels, type RefType } from './types';
import { TravelForm, kindLabels, type Kind, type Booking } from './TravelForm';
import { TravelDetails } from './TravelDetails';
import { instant } from './selection';
import { Avatar, Bubble, Disclosure, PageHead } from '@/components/ui';
import { BedDouble, LockKeyhole, Plane, Plus, SquarePen, SlidersHorizontal, Ticket, TrainFront } from 'lucide-react';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { sceneFor, placeFor } from '@/lib/scene';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useDestinations } from '@/features/destinations/hooks';
import { useToast } from '@/components/Toast';
import { groupWallet } from './selection';
import { walletDate, walletDateTime, walletTime } from './wallet-time';
import { BookingStatus } from './BookingStatus';
import { BookingCards } from './BookingCards';
import './travel.css';
export default function WalletPage() {
  if (!travelEnabled)
    return <div className="p-6">
      <p>旅行票夾尚未啟用</p>
      <Link href="/">返回首頁</Link>
      <BottomTabs />
    </div>;
  return <EnabledWallet />;
}
function EnabledWallet() {
  const { id: tripId } = useParams<{
    id: string;
  }>(), { myId } = useCurrentMember();
  const trip = useTrip(tripId), destination = useDestinations(tripId);
  const { toast } = useToast();
  const [now, setNow] = useState(() => experienceNow());
  useEffect(() => { const timer = setInterval(() => setNow(experienceNow()), 60000); return () => clearInterval(timer); }, []);
  const query = useTravel(tripId), { data: members } = useTripMembers(tripId);
  const [date, setDate] = useState(''), [category, setCategory] = useState(''), [member, setMember] = useState(''), [status, setStatus] = useState('');
  const [form, setForm] = useState<{
    kind: Kind;
    initial?: Booking;
    members: string[];
  } | null>(null);
  const [privateItem, setPrivateItem] = useState<{
    kind: RefType;
    id: string;
    title: string;
  } | null>(null);
  const remove = useTravelSave(async (id: string, operation) => {
    const r = await recycleRemove('wallet', id);
    if (r.error)
      throw new Error(r.error.message);
    operation.assert();
    toast('已移至回收桶', 'success');
  });
  const data = query.data;
  const mates = useMates();
  const shared = mates?.isError ? [] : mates?.data?.items ?? [];
  const open = (kind: Kind, initial?: Booking) => setForm({ kind, initial, members: !initial ? [] : kind === 'flight' ? data!.passengers.filter(p => p.segment_id === initial.id).map(p => p.member_id) : kind === 'stay' ? data!.guests.filter(g => g.stay_id === initial.id).map(g => g.member_id) : kind === 'wallet' ? data!.holders.filter(h => h.wallet_item_id === initial.id).map(h => h.member_id) : [] });
  const [memberError, setMemberError] = useState('');
  const edit = async (kind: Kind, row: Booking) => {
    if (kind === 'transport') {
      open(kind, row);
      return;
    }
    try {
      const members = await travelApi.bookingMembers(kind, row.id);
      setForm({ kind, initial: row, members });
      setMemberError('');
    }
    catch {
      setMemberError('無法編輯此訂單或載入成員，請確認建立者權限');
    }
  };
  const actions = (kind: Kind, row: Booking, title: string) => <div className="travel-booking-actions">
    {kind!=='wallet' && data?.wallet.filter(w=>w.ref_id===row.id && w.ref_type===(kind==='flight'?'flight_segment':kind==='stay'?'lodging_stay':'transport_segment')).map(w=><Button key={w.id} variant="secondary" onClick={()=>setPrivateItem({kind:'wallet_item',id:w.id,title:w.title})}>{w.title} 查看詳情</Button>)}
    <Button
      size="sm"
      variant="ghost"
      icon={<SquarePen aria-hidden="true" />}
      aria-label={`編輯${kindLabels[kind]}`}
      onClick={() => void edit(kind, row)}
    >
      {kind === 'wallet' ? '編輯' : `編輯${kindLabels[kind]}`}
    </Button>
    <Button
      size="sm"
      variant="ghost"
      icon={<LockKeyhole aria-hidden="true" />}
      onClick={() => setPrivateItem({ kind: kind === 'flight' ? 'flight_segment' : kind === 'stay' ? 'lodging_stay' : kind === 'transport' ? 'transport_segment' : 'wallet_item', id: row.id, title })}
    >私人資料</Button>
    {RECYCLE_BIN && kind === 'wallet' && <Disclosure summary="更多" className="travel-more">
      <Button
        size="sm"
        variant="ghost"
        aria-label={`刪除票券 ${title}`}
        disabled={remove.isPending}
        onClick={() => remove.mutate(row.id)}
      >移至回收桶</Button>
    </Disclosure>}
  </div>;
  const flights = [...(data?.flights ?? [])].sort((a, b) => instant(a.dep_local, a.dep_tz) - instant(b.dep_local, b.dep_tz));
  const tickets = data?.wallet.filter(w => !walletBookingVisible(w,tripId,data) && (!date || w.use_local?.slice(0, 10) === date) && (!category || w.category === category) && (!member || data.holders.some(h => h.wallet_item_id === w.id && h.member_id === member)) && (!status || [w.reservation_status, w.payment_status, w.ticket_status].includes(status as never))).sort((a, b) => a.use_local && a.tz && b.use_local && b.tz ? instant(a.use_local, a.tz) - instant(b.use_local, b.tz) : a.use_local ? -1 : b.use_local ? 1 : a.id.localeCompare(b.id)) ?? [];
  const addEntries = <>
    <section aria-label="新增訂單">
      <div className="ui-tiles travel-add">
        {(Object.keys(kindLabels) as Kind[]).map((kind, i) => {
          const Icon = { flight: Plane, stay: BedDouble, transport: TrainFront, wallet: Ticket }[kind];
          return <button
            key={kind}
            aria-label={`新增${kindLabels[kind]}`}
            className="ui-tile"
            onClick={() => open(kind)}
          >
            <Bubble tint={(['a', 'b', 'c', 'd'] as const)[i]}>
              <Icon />
            </Bubble>
            <span>
              <Plus aria-hidden="true" size={14} />
              {kindLabels[kind]}
            </span>
          </button>;
        })}
      </div>
    </section>
  </>;
  return <main className="travel-page">
    <PageHead
      scene={sceneFor(destination.segment?.city, trip.data?.name)}
      title="旅行票夾"
      actions={<TripReturnLink tripId={tripId} className="ui-glass" />}
    >
      {trip.data?.name ?? '當地時間 · 票券隨身帶著走'}
    </PageHead>
    {remove.isError && <p role="alert">無法刪除票券，請確認目前權限、付款與引用狀態。</p>}
    {memberError && <p role="alert">
      {memberError}
    </p>}
    {query.isPending ? <p role="status">載入旅行資料中…</p> : query.isError ? <Card role="alert">旅行資料載入失敗，請確認權限與連線。<Button onClick={() => query.refetch()}>重試</Button></Card> : <>
      <MatesPanel tripId={tripId} mode="wallet" addEntries={addEntries} sourceContent={item=>{
        const flight=item.kind==='flight'?data?.flights.find(f=>f.id===item.source_id):undefined;
        const stay=item.kind==='lodging'?data?.stays.find(s=>s.id===item.source_id):undefined;
        if(!flight && !stay)return null;
        return <BookingCards flights={flight?[flight]:[]} data={data?{...data,stays:stay?[stay]:[],transports:[]}:undefined} tripId={tripId} actions={actions} />;
      }} hasBookings={!!(flights.length || data?.stays.length || data?.transports.length)} bookings={
        <BookingCards
          flights={flights.filter(f=>!bookingSharedItem(shared,tripId,'flight',f.id))}
          data={data?{...data,stays:data.stays.filter(s=>!bookingSharedItem(shared,tripId,'lodging',s.id))}:undefined}
          tripId={tripId}
          actions={actions}
        />
      } />
      <Disclosure
        summary={`篩選${[date, category, member, status].filter(Boolean).length ? ` · ${[date, category, member, status].filter(Boolean).length}` : ''}`}
        icon={<SlidersHorizontal aria-hidden="true" />}
        open={[date, category, member, status].some(Boolean) || undefined}
      >
        <section aria-label="票夾篩選" className="travel-filters">
          <label>日期<Input
            aria-label="篩選日期"
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
          /></label>
          <label>類別<select
            className="travel-select"
            aria-label="篩選類別"
            value={category}
            onChange={e => setCategory(e.target.value)}
          >
            <option value="">全部類別</option>
            {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>
              {label}
            </option>)}
          </select></label>
          <label>成員<select
            className="travel-select"
            aria-label="篩選成員"
            value={member}
            onChange={e => setMember(e.target.value)}
          >
            <option value="">可見成員</option>
            {members.map(m => <option key={m.id} value={m.id}>
              {m.nickname}
              {m.id === myId ? '（我）' : ''}
            </option>)}
          </select></label>
          <label>狀態<select
            className="travel-select"
            aria-label="篩選狀態"
            value={status}
            onChange={e => setStatus(e.target.value)}
          >
            <option value="">全部狀態</option>
            {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>
              {label}
            </option>)}
          </select></label>
        </section>
      </Disclosure>
      {(tickets.length > 0 || [date, category, member, status].some(Boolean)) && <section aria-label="我的票券" data-testid="travel-wallet" className="space-y-3">
        <h2 className="text-lg font-bold">我的票券</h2>
        {!tickets.length && <Card>沒有符合條件的票券</Card>}
        {groupWallet(tickets, now).map(group => group.items.length > 0 && <div key={group.label} className="travel-ticket-group">
          <h3 className="travel-day-label">
            {group.label}
            <span>{group.items.length} 張</span>
          </h3>
          <div className="travel-ticket-grid">
            {group.items.map(w => {
              const flight = w.category === 'flight' && w.ref_type === 'flight_segment' ? data?.flights.find(f => f.id === w.ref_id) : undefined;
              return <article className="ui-ticket travel-ticket" key={w.id}>
                <div className="travel-ticket-top">
                  <PlaceArt place={placeFor(w.category, w.title)} />
                  <span className="ui-muted">
                    {categories[w.category]}
                  </span>
                  <h3>
                    {w.title}
                  </h3>
                  {flight ? <>
                    <div className="travel-airports">
                      <div>
                        <strong>
                          {flight.dep_airport}
                        </strong>
                        <b>
                          {walletTime(flight.dep_local)}
                        </b>
                        <small>
                          {airportCity(flight.dep_airport)}
                        </small>
                      </div>
                      <span className="travel-flight-path">
                        <Plane aria-hidden="true" />
                      </span>
                      <div>
                        <strong>
                          {flight.arr_airport}
                        </strong>
                        <b>
                          {walletTime(flight.arr_local)}
                        </b>
                        <small>
                          {airportCity(flight.arr_airport)}
                        </small>
                      </div>
                    </div>
                    <p className="travel-flight-date" title={`${w.use_local ?? ''} ${w.tz ?? ''}`}>
                      {w.use_local ? walletDate(w.use_local) : walletDate(flight.dep_local)}
                    </p>
                  </> : <p className="travel-ticket-time" title={`${w.use_local ?? ''} ${w.tz ?? ''}`}>
                    {walletDateTime(w.use_local, w.tz)}
                  </p>}
                </div>
                <div className="ui-perforation" />
                <div className="travel-ticket-bottom">
                  <BookingStatus {...w} />
                  <p className="travel-private-note"><LockKeyhole aria-hidden="true" size={15} />私人資料於詳情內查看</p>
                  <Button
                    className="travel-open"
                    aria-label={`${w.title} 查看詳情`}
                    icon={<Ticket aria-hidden="true" />}
                    onClick={() => setPrivateItem({ kind: 'wallet_item', id: w.id, title: w.title })}
                  >查看詳情</Button>
                  {actions('wallet', w, w.title)}
                </div>
              </article>;
            })}
          </div>
        </div>)}
      </section>}
      {LODGING_ALLOCATION && data && <Disclosure summary="入住分配與費用"><LodgingPanel tripId={tripId} data={data} /></Disclosure>}
      {!LODGING_ALLOCATION && hotelChanges(data?.stays ?? [], data?.guests ?? []).map(c => <p role="status" key={c.key}>{c.date} 換宿提醒：{c.from} → {c.to}，請安排交通與行李寄放。</p>)}
      {!!data?.preparation.length && <section className="mt-6 space-y-2">
        <h2 className="font-bold">同行準備狀態</h2>
        <Card className="travel-preparation-card">
          {[...new Set(data.preparation.map(p => p.member_id))].map(memberId => {
            const name = members.find(m => m.id === memberId)?.nickname ?? '同行成員';
            return <div key={memberId} className="travel-preparation">
              <Avatar id={memberId} name={name} />
              <div>
                <strong>
                  {name}
                </strong>
                {data.preparation.filter(p => p.member_id === memberId).map(p => <div className="travel-preparation-category" key={p.category}>
                  <span className="ui-muted">
                    {categories[p.category]}
                  </span>
                  <BookingStatus {...p} />
                </div>)}
              </div>
            </div>;
          })}
        </Card>
      </section>}
    </>}
    {(query.isPending || query.isError) && <Disclosure summary="新增">{addEntries}</Disclosure>}
    {form && <Modal
      isOpen
      onClose={() => setForm(null)}
      title={`${form.initial ? '編輯' : '新增'}${kindLabels[form.kind]}`}
    >
      <TravelForm
        key={`${form.kind}-${form.initial?.id ?? 'new'}`}
        kind={form.kind}
        tripId={tripId}
        initial={form.initial}
        memberIds={form.members}
        onSaved={() => setForm(null)}
        onClose={() => setForm(null)}
      />
    </Modal>}
    {privateItem && <TravelDetails {...privateItem} tripId={tripId} onClose={() => setPrivateItem(null)} />}
    <BottomTabs />
  </main>;
}
