'use client';
import TripReturnLink from '@/features/itinerary/components/TripReturnLink';
import { useParams } from 'next/navigation';
import { TripControls } from '@/features/management/TripSettings';
import { useMates } from './MatesProvider';
import '@/features/management/style.css';
import { PageHead, Disclosure } from '@/components/ui';
import BottomTabs from '@/components/BottomTabs';
import MatesPanel from './MatesPanel';
export default function MatesPage({ mode }: { mode: 'mates' | 'activity' }) {
 const {id}=useParams<{id:string}>();
 const data=useMates()?.data;
 return <main className="ui-page mates-page">
  <PageHead scene="coast" title={mode==='mates'?'旅伴管理':'操作紀錄'} actions={<TripReturnLink tripId={id} />} />
  <MatesPanel tripId={id} mode={mode} />
  {mode==='mates' && data?.organizer && <Disclosure summary="管理同行成員與資格"><div className="mgmt"><TripControls tripId={id} memberId={data.me} peopleOnly /></div></Disclosure>}
  <BottomTabs />
 </main>;
}
