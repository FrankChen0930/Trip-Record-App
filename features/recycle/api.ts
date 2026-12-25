import { recycleErrorMessage } from './errors';
import { supabase } from '@/lib/supabase/client';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
export type RecycleKind = 'candidate' | 'itinerary' | 'memo' | 'expense' | 'wallet';
export interface RecycledRow { id: string; kind: RecycleKind; title: string; deleted_at: string; expires_at: string }
export interface PlanSnapshot { id: string; version: number; created_at: string; restored_from: string | null }
const tables: Record<RecycleKind,string> = {candidate:'trip_bucket_list',itinerary:'trip_itinerary',memo:'trip_memos',expense:'trip_expenses',wallet:'wallet_items'};
export const recycleApi = {
 async list(trip: string): Promise<RecycledRow[]> {
  const {data,error}=await supabase.rpc('app_recycle_list',{p_trip:trip});
  if(error) throw error; return data;
 },
 async snapshots(trip: string): Promise<PlanSnapshot[]> {
  const {data,error}=await supabase.from('trip_plan_snapshots').select('id,version,created_at,restored_from').eq('trip_id',trip).order('created_at',{ascending:false});
  if(error) throw error; return data;
 },
 write(kind:RecycleKind,id:string,action:'delete'|'restore',version:number) {
  return supabase.rpc('app_recycle_write',{p_kind:kind,p_id:id,p_action:action,p_version:version});
 },
 restoreSnapshot(trip:string,id:string,version:number) {
  return supabase.rpc('app_restore_plan_snapshot',{p_trip:trip,p_snapshot:id,p_version:version});
 },
};
// Existing delete controls use an RPC because deleted rows fail RLS RETURNING.
// Resolve the current trip CAS in this session; no retry may conceal a conflict.
export async function recycleRemove(kind:RecycleKind,id:string) {
 const op=captureSessionOperation();
 const row=await op.run(()=>supabase.from(tables[kind]).select('trip_id').eq('id',id).single());
 if(row.error) return {data:null,error:{...row.error,message:recycleErrorMessage(row.error)}};
 const trip=await op.run(()=>supabase.from('trips').select('version').eq('id',row.data.trip_id).single());
 if(trip.error) return {data:null,error:{...trip.error,message:recycleErrorMessage(trip.error)}};
 const result=await op.run(()=>recycleApi.write(kind,id,'delete',trip.data.version));
 return {...result,error:result.error?{...result.error,message:recycleErrorMessage(result.error)}:null,data:result.error?null:[{id:result.data.id as string}]};
}
