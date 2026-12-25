import { captureSessionOperation, type SessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
import type { Flight, Stay, Transport, Wallet, PrivateDetails, TravelData, RefType } from './types';
export const travelEnabled = process.env.NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS === '1';
export const conflictMessage = '資料已被他人更新，請重新整理';
export type TravelTables = { flight_segments: Flight; lodging_stays: Stay; transport_segments: Transport; wallet_items: Wallet; booking_private_details: PrivateDetails };
export type TravelTable = keyof TravelTables;
type Input<T> = Omit<T, 'id' | 'version'>;
function enabled() { if (!travelEnabled) throw new Error('旅行票夾尚未啟用'); }
async function rows<T>(table: string, tripId: string): Promise<T[]> {
  const {data,error}=await supabase.from(table).select('*').eq('trip_id',tripId);
  if(error) throw new Error(error.message); return data as T[];
}
export const travelApi = {
  async saveBooking(kind: 'flight'|'stay'|'wallet', input: Record<string, unknown>, memberIds: string[], id: string | null, version: number | null, operation: SessionOperation) {
    enabled();
    const {created_by: _owner, ...payload}=input; void _owner;
    const {data,error}=await operation.run(()=>supabase.rpc('app_save_travel_booking',{p_kind:kind,p_id:id,p_version:version,p_input:payload,p_members:memberIds}));
    if(error) throw new Error(error.code==='40001'?conflictMessage:error.message);
    return data as Flight|Stay|Wallet;
  },
  async bookingMembers(kind: 'flight'|'stay'|'wallet', id: string) {
    enabled(); const {data,error}=await supabase.rpc('app_travel_booking_members',{p_kind:kind,p_id:id});
    if(error) throw new Error(error.message); return data as string[];
  },
  async recordPayment(input: Record<string, unknown>, operation: SessionOperation) {
    enabled(); const {data,error}=await operation.run(()=>supabase.rpc('app_record_booking_payment',input));
    if(error) throw new Error(error.message); return data as string;
  },
  async decidePayment(id:string, decision:'accept'|'later'|'reject', operation:SessionOperation) {
    enabled(); const {data,error}=await operation.run(()=>supabase.rpc('app_decide_booking_payment',{p_event:id,p_decision:decision}));
    if(error) throw new Error(error.message); return data;
  },
  async list(tripId: string): Promise<TravelData> {
    enabled();
    const [flights,stays,transports,wallet,preparation]=await Promise.all([
      rows<Flight>('flight_segments',tripId),rows<Stay>('lodging_stays',tripId),rows<Transport>('transport_segments',tripId),rows<Wallet>('wallet_items',tripId),rows<TravelData['preparation'][number]>('travel_preparation_status',tripId),
    ]);
    async function links<T>(table: string, column: string, ids: string[]): Promise<T[]> {
      if(!ids.length) return [];
      const {data,error}=await supabase.from(table).select('*').in(column,ids);
      if(error) throw new Error(error.message); return data as T[];
    }
    const [passengers,guests,holders]=await Promise.all([
      links<TravelData['passengers'][number]>('flight_segment_passengers','segment_id',flights.map(f=>f.id)),
      links<TravelData['guests'][number]>('lodging_stay_members','stay_id',stays.map(s=>s.id)),
      links<TravelData['holders'][number]>('wallet_item_holders','wallet_item_id',wallet.map(w=>w.id)),
    ]);
    return {flights,stays,transports,wallet,passengers,guests,holders,preparation};
  },
  async create<K extends TravelTable>(table: K, input: Input<TravelTables[K]>, operation: SessionOperation = captureSessionOperation()): Promise<TravelTables[K]> {
    enabled();
    // A new flight is not readable until its passenger links exist. Use a local UUID,
    // check the INSERT result, then let the existing member-link step and refresh resolve visibility.
    if (table === 'flight_segments') {
      const id = crypto.randomUUID();
      const { error } = await operation.run(() => supabase.from(table).insert({ ...input, id }));
      if (error) throw new Error(error.message);
      return { ...input, id, version: 1 } as TravelTables[K];
    }
    const {data,error}=await operation.run(() => supabase.from(table).insert(input).select('*').single());
    if(error) throw new Error(error.message); return data as TravelTables[K];
  },
  async update<K extends TravelTable>(table: K, id: string, version: number, input: Partial<Input<TravelTables[K]>>, operation: SessionOperation = captureSessionOperation()): Promise<TravelTables[K]> {
    enabled(); const {data,error}=await operation.run(() => supabase.from(table).update({...input,version:version+1}).eq('id',id).eq('version',version).select('*'));
    if(error) throw new Error(error.message);
    if(data.length!==1) throw new Error(conflictMessage); return data[0] as TravelTables[K];
  },
  async addMembers(kind: 'flight'|'stay'|'wallet', id: string, memberIds: string[], operation: SessionOperation = captureSessionOperation()) {
    enabled(); operation.assert(); if(!memberIds.length) return;
    const [table,key]=kind==='flight'?['flight_segment_passengers','segment_id']:kind==='stay'?['lodging_stay_members','stay_id']:['wallet_item_holders','wallet_item_id'];
    const {error}=await operation.run(() => supabase.from(table).upsert(memberIds.map(member_id=>({[key]:id,member_id})), {onConflict:`${key},member_id`,ignoreDuplicates:true}));
    if(error) throw new Error(error.message);
  },
  async privateDetails(kind: RefType, id: string): Promise<PrivateDetails[]> {
    enabled(); const {data,error}=await supabase.from('booking_private_details').select('*').eq('ref_type',kind).eq('ref_id',id);
    if(error) throw new Error(error.message); return data as PrivateDetails[];
  },
};
