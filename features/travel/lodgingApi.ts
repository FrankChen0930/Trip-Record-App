import { supabase } from '@/lib/supabase/client';
import { LODGING_ALLOCATION } from '@/lib/featureFlags';
import type { SessionOperation } from '@/features/auth/sessionBoundary';
import { conflictMessage } from './api';
import type { Stay } from './types';
import type { RoomAllocation } from './lodging';
export async function saveLodging(input:Record<string,unknown>,members:string[],rooms:RoomAllocation[],id:string|null,version:number|null,operation:SessionOperation) {
 if(!LODGING_ALLOCATION)throw new Error('住宿提醒與分房尚未啟用');
 const {data,error}=await operation.run(()=>supabase.rpc('app_save_lodging',{p_id:id,p_version:version,p_input:input,p_members:members,p_rooms:rooms}));
 if(error)throw new Error(error.code==='40001'?conflictMessage:error.code==='23514'?'請核對住宿成員、各房價格及住宿總價':error.code==='42501'?'目前無法修改此住宿':error.message);
 return data as Stay;
}
