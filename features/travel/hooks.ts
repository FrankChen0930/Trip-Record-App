import { RECYCLE_BIN } from '@/lib/featureFlags';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { captureSessionOperation, type SessionOperation } from '@/features/auth/sessionBoundary';
import { travelRefreshOptions } from '@/lib/realtimeConfig';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { travelApi, travelEnabled } from './api';
import type { RefType } from './types';
export function useTravel(tripId: string) {
  const {myId}=useCurrentMember();
  return useQuery({...travelRefreshOptions,queryKey:['travel',myId,tripId], enabled:travelEnabled && !!myId && !!tripId, queryFn:()=>travelApi.list(tripId)});
}
export function useTravelPrivate(kind: RefType, id: string | null) {
  const {myId}=useCurrentMember();
  return useQuery({...travelRefreshOptions,queryKey:['travel',myId,'private',kind,id],enabled:travelEnabled && !!myId && !!id,queryFn:()=>travelApi.privateDetails(kind,id!)});
}
export function useTravelSave<T>(save: (input:T, operation:SessionOperation)=>Promise<unknown>) {
  const client=useQueryClient();
  return useMutation({mutationFn:(input:T)=>{const operation=captureSessionOperation();return operation.run(()=>save(input,operation));},onSuccess:async()=>{if(RECYCLE_BIN){await client.invalidateQueries();return;}await Promise.all([client.invalidateQueries({queryKey:['travel']}),client.invalidateQueries({queryKey:['expenses']})]);}});
}
