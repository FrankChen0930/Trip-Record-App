import type {Row} from './seed';
const allowed=['pace','departAfter','returnBefore','dailyPlaceCount','walkingMinutes','transport','queueMinutes','dietaryNeeds','shopping','dailyBudget','allowSubgroups','freeMinutes','rainBackup'];
export function preferencesRpc(name:string,args:Row,tables:Record<string,Row[]>,me:Row|undefined,canTrip:(id:unknown)=>boolean):{data?:unknown;error?:string}|undefined{
 if(!['app_preferences_read','app_preferences_shared','app_preferences_write'].includes(name))return;
 const trip=tables.trips.find(t=>t.id===args.p_trip);
 if(!me||me.status!=='active'||(args.p_trip!==null&&(!trip||!canTrip(args.p_trip))))return {error:'PREFERENCES_FORBIDDEN'};
 const personal=()=>tables.preference_defaults.find(r=>r.member_id===me.id);
 const own=()=>tables.preference_trips.find(r=>r.trip_id===args.p_trip&&r.member_id===me.id);
 const read=()=>({default_version:personal()?.version??0,version:own()?.version??0,defaults:personal()?.values??{},overrides:own()?.values??{},effective:{...(personal()?.values as object??{}),...(own()?.values as object??{})},shared:own()?.shared??{}});
 if(name==='app_preferences_shared')return {data:tables.preference_trips.filter(r=>r.trip_id===args.p_trip&&Object.keys(r.shared as object).length&&tables.trip_members.some(m=>m.id===r.member_id&&m.status==='active')&&(trip?.organizer_member_id===r.member_id||tables.trip_participants.some(p=>p.trip_id===args.p_trip&&p.member_id===r.member_id))).map(r=>({member_id:r.member_id,nickname:tables.trip_members.find(m=>m.id===r.member_id)?.nickname,values:r.shared}))};
 if(name==='app_preferences_read')return {data:read()};
 const values=args.p_values as Record<string,string>,share=args.p_share as string[],isPersonal=args.p_trip===null;
 if(!values||Array.isArray(values)||typeof values!=='object'||Object.entries(values).some(([k,v])=>!allowed.includes(k)||typeof v!=='string'||!v.trim()||v.length>500)||!Array.isArray(share)||share.some(k=>!allowed.includes(k))||(isPersonal&&share.length))return {error:'PREFERENCES_INVALID'};
 const old=isPersonal?personal():own();
 if((!isPersonal&&args.p_default_version!==(personal()?.version??0))||args.p_version!==(old?.version??0))return {error:'PREFERENCES_VERSION_CONFLICT'};
 const effective={...(personal()?.values as object??{}),...values} as Record<string,string>;
 if(share.some(k=>!effective[k]))return {error:'PREFERENCES_INVALID'};
 const shared=Object.fromEntries(share.map(k=>[k,effective[k]]));
 if(!isPersonal&&['archived','completed'].includes(String(trip?.manual_lifecycle??trip?.lifecycle))&&(JSON.stringify(values)!==JSON.stringify(old?.values??{})||Object.entries(shared).some(([k,v])=>(old?.shared as Record<string,string>)?.[k]!==v)))return {error:'PREFERENCES_FORBIDDEN'};
 const row={member_id:me.id,trip_id:args.p_trip,version:Number(old?.version??0)+1,values:structuredClone(values),shared};
 if(old)Object.assign(old,row);else tables[isPersonal?'preference_defaults':'preference_trips'].push(row);
 return {data:read()};
}
