'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import Modal from '@/components/Modal';
import { useSession } from '@/features/auth/hooks/useSession';
import { membershipEnabled } from '@/features/management/hooks';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import type { Flight, Stay } from '@/features/travel/types';
import { flightSummary, lodgingSummary, type Kind } from './model';
import { matesApi } from './api';
import SummaryForm from './SummaryForm';
import './mates.css';
export default function ShareSummary({tripId,kind,row,guestIds=[]}:{tripId:string;kind:Kind;row:Flight|Stay;guestIds?:string[]}) {
 const {myId}=useCurrentMember(),{session}=useSession();
 if(!membershipEnabled || !session || !myId || (kind==='flight'? (row as Flight).created_by!==myId:!guestIds.includes(myId)))return null;
 return <Share key={`${session.user.id}:${tripId}:${row.id}`} tripId={tripId} kind={kind} row={row} />;
}
function Share({tripId,kind,row}:{tripId:string;kind:Kind;row:Flight|Stay}) {
 const [open,setOpen]=useState(false),[notice,setNotice]=useState('');const client=useQueryClient();
 return <><Button variant="secondary" onClick={()=>{setOpen(true);setNotice('');}}>分享行程摘要</Button>{notice && <p role="status">{notice}</p>}<Modal isOpen={open} title="分享行程摘要" onClose={()=>setOpen(false)}>{open && <SummaryForm sharing initial={{kind,summary:kind==='flight'?flightSummary(row as Flight):lodgingSummary(row as Stay),status:'pending',assignee:null}} onCancel={()=>setOpen(false)} onSave={async(value,op,request)=>{await matesApi.share(tripId,kind,row.id,request,value.summary,op);await op.run(()=>client.invalidateQueries({queryKey:['travel-mates']}));setOpen(false);setNotice('已分享摘要，所有本趟旅伴可在旅程首頁查看。');}} />}</Modal></>;
}
