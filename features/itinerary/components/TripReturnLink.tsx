'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from '@/features/auth/hooks/useSession';
/** Explicit return controls restore the same date and position as browser Back. */
export default function TripReturnLink({tripId,className='ui-btn ui-btn-soft'}:{tripId:string;className?:string}){
 const router=useRouter(),{session}=useSession();
 return <Link className={className} href={`/trip/${tripId}`} onClick={event=>{
  if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
  try{
   const saved=JSON.parse(sessionStorage.getItem(`trip-return:${session?.user.id}:${tripId}`)??'null');
   if(!saved || !Number.isInteger(saved.day) || !Number.isFinite(saved.scroll))return;
   event.preventDefault();router.push(`/trip/${tripId}?day=${saved.day}&return=1`);
  }catch{/* A normal trip link still works when storage is unavailable. */}
 }}>返回旅程</Link>;
}
