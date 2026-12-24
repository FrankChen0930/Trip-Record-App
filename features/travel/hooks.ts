import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { travelApi, travelEnabled } from './api';
import type { RefType } from './types';
export function useTravel(tripId: string) {
  const {myId}=useCurrentMember();
  return useQuery({queryKey:['travel',myId,tripId], enabled:travelEnabled && !!myId && !!tripId, queryFn:()=>travelApi.list(tripId)});
}
export function useTravelPrivate(kind: RefType, id: string | null) {
  const {myId}=useCurrentMember();
  return useQuery({queryKey:['travel',myId,'private',kind,id],enabled:travelEnabled && !!myId && !!id,queryFn:()=>travelApi.privateDetails(kind,id!)});
}
export function useTravelSave<T>(save: (input:T)=>Promise<unknown>) {
  const client=useQueryClient();
  return useMutation({mutationFn:save,onSuccess:()=>client.invalidateQueries({queryKey:['travel']})});
}
