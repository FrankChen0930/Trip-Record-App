'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/features/auth/useSessionMutation';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleApi, type RecycleKind } from './api';
export function useRecycle(trip:string,version:number|undefined) {
 const client=useQueryClient();
 const rows=useQuery({queryKey:['recycle',trip],queryFn:()=>recycleApi.list(trip),enabled:RECYCLE_BIN,refetchOnWindowFocus:true});
 const snapshots=useQuery({queryKey:['recycle-snapshots',trip],queryFn:()=>recycleApi.snapshots(trip),enabled:RECYCLE_BIN});
 const mutation=useSessionMutation({mutationFn:async(input:{kind:RecycleKind|'snapshot';id:string;action:'delete'|'restore'})=>{
  if(version===undefined) throw new Error('VERSION_REQUIRED');
  const op=captureSessionOperation();
  const r=await op.run(()=>input.kind==='snapshot'?recycleApi.restoreSnapshot(trip,input.id,version):recycleApi.write(input.kind,input.id,input.action,version));
  if(r.error) throw new Error(r.error.message); return r.data;
 },onSettled:async()=>{await client.invalidateQueries();}});
 return {rows,snapshots,mutation};
}
