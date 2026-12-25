import type {Row} from './seed';
import {validateRooms,type RoomAllocation} from '../../features/travel/lodging.ts';
import {travelRpc} from './travel-rpc.ts';
export function lodgingRpc(name:string,args:Row,tables:Record<string,Row[]>,me:Row|undefined,canTrip:(id:unknown)=>boolean,newId:()=>string):{data?:unknown;error?:string;code?:string}|undefined {
 if(name!=='app_save_lodging')return;
 const input=args.p_input as Row,trip=tables.trips.find(t=>t.id===input?.trip_id);
 const fail=(error:string,code='42501')=>({error,code});
 if(!me||me.status!=='active'||!trip||trip.deleted_at||!canTrip(trip.id)||['archived','completed'].includes(String(trip.manual_lifecycle??trip.lifecycle)))return fail('LODGING_FORBIDDEN');
 const old=tables.lodging_stays.find(t=>t.id===args.p_id&&t.trip_id===trip.id);
 if(args.p_id&&!old)return fail('LODGING_FORBIDDEN');
 if(args.p_version!==(old?.version??null))return fail('TRAVEL_VERSION_CONFLICT','40001');
 const rooms=args.p_rooms as RoomAllocation[],members=args.p_members as string[];
 try{
 if(!Array.isArray(rooms)||!Array.isArray(members))throw new Error();
 validateRooms(rooms,members,input.total_price_minor as number|null,input.currency as string|null);
 if(members.some(id=>!tables.trip_participants.some(p=>p.trip_id===trip.id&&p.member_id===id)||!tables.trip_members.some(m=>m.id===id&&m.status==='active')))throw new Error();
 }catch{return fail('LODGING_ALLOCATION_INVALID','23514');}
 const result=travelRpc(tables,me,canTrip,newId,'app_save_travel_booking',{...args,p_kind:'stay'});
 if(!result)return fail('LODGING_INVALID');
 if('error' in result)return fail(result.error.message,result.error.code);
 const row=result.data as Row;row.rooms=structuredClone(rooms);row.version=Number(row.version)+1;
 const stored=tables.lodging_stays.find(s=>s.id===row.id)!;Object.assign(stored,row);
 return {data:row};
}
