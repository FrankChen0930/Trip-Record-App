'use client';
import {useQuery} from '@tanstack/react-query';
import {membershipEnabled,useMembership} from '@/features/management/hooks';
import {recordsApi} from './api';
export function useRecordState(tripId:string|undefined){
 const member=useMembership();
 const query=useQuery({queryKey:['records','state',member.data?.id,tripId],queryFn:()=>recordsApi.state(tripId!),enabled:membershipEnabled&&!!tripId&&!!member.data});
 return {state:query.data,expenseLocked:membershipEnabled&&(!query.data||['completed','archived'].includes(query.data)),photoLocked:membershipEnabled&&(!query.data||query.data==='archived')};
}
