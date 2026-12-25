import {supabase} from '@/lib/supabase/client';
import {recordError} from './model';
import type {Visit,Participation,RecordState} from './model';
async function checked<T>(request:PromiseLike<{data:unknown;error:{message:string}|null}>):Promise<T>{const {data,error}=await request;if(error)throw new Error(recordError(error.message));return data as T;}
export const recordsApi={
 state:async(trip:string):Promise<RecordState>=>{
  for(let attempt=0;attempt<2;attempt++){
   const {version}=await checked<{version:number}>(supabase.from('trips').select('version').eq('id',trip).single());
   const {data,error}=await supabase.rpc('app_transition_trip',{p_trip:trip,p_action:'refresh',p_version:version,p_reason:''});
   if(error?.code==='40001'&&attempt===0)continue;
   if(error)throw new Error(recordError(error.message));
   return (data as {state:RecordState}).state;
  }
  throw new Error('旅程狀態已變更，請重試。');
 },
 timezones:(trip:string,version:number,start:string,end:string,reason:string)=>checked<void>(supabase.rpc('app_set_trip_timezones',{p_trip:trip,p_version:version,p_start:start,p_end:end,p_reason:reason})),
 transition:(trip:string,action:string,version:number,reason:string)=>checked<{state:RecordState;version:number}>(supabase.rpc('app_transition_trip',{p_trip:trip,p_action:action,p_version:version,p_reason:reason})),
 visits:(trip:string)=>checked<Visit[]>(supabase.from('actual_visits').select('*').eq('trip_id',trip).order('visit_date')),
 participation:(trip:string)=>checked<Participation[]>(supabase.from('activity_participation').select('itinerary_id,member_id,subgroup,skipped').eq('trip_id',trip)),
 participate:(trip:string,item:string,skipped:boolean,group:string)=>checked<void>(supabase.rpc('app_set_activity_participation',{p_trip:trip,p_item:item,p_skipped:skipped,p_group:group})),
 confirm:(trip:string,day:number,date:string)=>checked<number>(supabase.rpc('app_confirm_day',{p_trip:trip,p_day:day,p_date:date})),
 save:(trip:string,key:string,date:string,location:string,rating:number|null,coordinates?:{lat:number|null;lng:number|null})=>checked<string>(supabase.rpc('app_save_visit',{p_trip:trip,p_key:key,p_date:date,p_location:location,p_rating:rating,...(coordinates===undefined?{}:{p_lat:coordinates.lat,p_lng:coordinates.lng,p_clear_coordinates:coordinates.lat===null&&coordinates.lng===null})})),
};
