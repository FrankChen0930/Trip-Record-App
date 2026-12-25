import type {Row} from './seed';
import { transportLabels } from '../../features/travel/transport.ts';
export function transportRpc(name:string,args:Row,tables:Record<string,Row[]>,me:Row|undefined,canTrip:(id:unknown)=>boolean,newId:()=>string):{data?:unknown;error?:string;code?:string}|undefined {
 if(name!=='app_save_transport')return;
 const trip=tables.trips.find(t=>t.id===args.p_trip);
 if(!me||me.status!=='active'||!trip||trip.deleted_at||!canTrip(trip.id)||['archived','completed'].includes(String(trip.manual_lifecycle??trip.lifecycle)))return {error:'TRANSPORT_FORBIDDEN'};
 const old=tables.transport_segments.find(t=>t.id===args.p_id&&t.trip_id===trip.id&&!t.deleted_at);
 if(args.p_id&&!old)return {error:'TRANSPORT_FORBIDDEN'};
 if(args.p_version!==(old?.version??null))return {error:'TRANSPORT_VERSION_CONFLICT',code:'40001'};
 const input=args.p_input as Row;
 if(!input||Array.isArray(input)||typeof input!=='object')return {error:'TRANSPORT_INVALID'};
 const detailed=input.detailed??false,legs=input.legs??[];
 if(typeof detailed!=='boolean'||!Array.isArray(legs)||(!detailed&&legs.length)||(detailed&&(!legs.length||legs.length>50))||legs.some((l:Row)=>!l||!(String(l.mode) in transportLabels)||!['unknown','estimate','timetable'].includes(String(l.timing))||(l.minutes!=null&&(!Number.isInteger(l.minutes)||Number(l.minutes)<0||Number(l.minutes)>100000))))return {error:'TRANSPORT_INVALID'};
 const row={...old,...structuredClone(input),id:old?.id??newId(),trip_id:trip.id,version:Number(old?.version??0)+1,mode:input.mode??'unknown',status:input.status??'estimate',detailed,legs,minutes:detailed?null:input.minutes??null};
 if(old)Object.assign(old,row);else tables.transport_segments.push(row);
 return {data:row};
}
