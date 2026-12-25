import { supabase } from '@/lib/supabase/client';
import type { Currency } from '@/lib/domain/money';
export interface Destination {
 country:string; city:string; start_date:string; end_date:string;
 language:string; currency:Currency; timezone:string; lat:number; lng:number;
}
export interface DestinationSettings {version:number; day_zero:boolean; segments:Destination[]}
export const destinationsApi={
 async read(trip:string):Promise<DestinationSettings>{
  const {data,error}=await supabase.rpc('app_destinations_read',{p_trip:trip});
  if(error)throw new Error(error.message);if(!data)throw new Error('目的地資料讀取失敗');return data;
 },
 async save(trip:string,value:DestinationSettings):Promise<DestinationSettings>{
  const {data,error}=await supabase.rpc('app_destinations_write',{p_trip:trip,p_version:value.version,p_day_zero:value.day_zero,p_segments:value.segments});
  if(error)throw new Error(error.message);if(!data)throw new Error('目的地資料儲存失敗');return data;
 }
};
