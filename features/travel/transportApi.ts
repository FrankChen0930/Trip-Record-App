import { captureSessionOperation, type SessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
import { DETAILED_TRANSPORT } from '@/lib/featureFlags';
import { conflictMessage } from './api';
import type { Transport } from './types';
export async function saveTransport(trip:string,initial:Transport|undefined,input:Record<string,unknown>,operation:SessionOperation=captureSessionOperation()):Promise<Transport> {
 if(!DETAILED_TRANSPORT) throw new Error('詳細交通尚未啟用');
 const {data,error}=await operation.run(()=>supabase.rpc('app_save_transport',{p_trip:trip,p_id:initial?.id??null,p_version:initial?.version??null,p_input:input}));
 if(error) throw new Error(error.code==='40001'?conflictMessage:error.message);
 return data as Transport;
}
