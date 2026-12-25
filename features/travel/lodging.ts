import { isLocalDate, dateDifference } from '../../lib/domain/time.ts';
import { money, splitEqual, type Currency, currencyExponents } from '../../lib/domain/money.ts';
import type { Stay } from './types.ts';
export interface RoomAllocation { name:string; room_type:string; price_minor:number; member_ids:string[] }
export function validateRooms(rooms:readonly RoomAllocation[],members:readonly string[],total:number|null,currency:string|null) {
 if(!members.length||new Set(members).size!==members.length) throw new Error('請選擇住宿成員');
 if(!rooms.length)return;
 const assigned=rooms.flatMap(r=>r.member_ids);
 if(rooms.length>50||total===null||!Number.isSafeInteger(total)||!currency||!(currency in currencyExponents)||rooms.some(r=>!r.name.trim()||r.name.length>100||r.room_type.length>100||!Number.isSafeInteger(r.price_minor)||r.price_minor<0||!r.member_ids.length)||new Set(assigned).size!==assigned.length||assigned.length!==members.length||assigned.some(id=>!members.includes(id))) throw new Error('每位住宿成員須分配至一間房，房價須為有效金額');
 if(rooms.reduce((sum,r)=>sum+BigInt(r.price_minor),BigInt(0))!==BigInt(total)) throw new Error('各房價格合計須等於住宿總價');
}
/** Deterministic minor-unit remainder allocation, shared with the expense domain. */
export function lodgingShares(stay:Pick<Stay,'rooms'|'total_price_minor'|'currency'>,members:string[]) {
 if(stay.total_price_minor===null||!stay.currency||!(stay.currency in currencyExponents)||!members.length)return [];
 const rooms=stay.rooms??[];
 validateRooms(rooms,members,stay.total_price_minor,stay.currency);
 return (rooms.length?rooms:[{price_minor:stay.total_price_minor,member_ids:members}]).flatMap(room=>splitEqual(money(room.price_minor,stay.currency as Currency),room.member_ids));
}
export interface LodgingHint {key:string;date:string;memberId:string;kind:'gap'|'overlap'|'change';names:string[]}
/** Local calendar nights: check-in inclusive, check-out exclusive; parallel groups do not conflict. */
export function lodgingHints(start:string|null|undefined,end:string|null|undefined,stays:readonly Stay[],guests:readonly {stay_id:string;member_id:string}[],memberIds:readonly string[]):LodgingHint[] {
 if(!start||!end||!isLocalDate(start)||!isLocalDate(end))return [];
 const count=dateDifference(start,end);
 if(count<0||count>3660)return [];
 const result:LodgingHint[]=[];
 for(const memberId of memberIds){
  const mine=stays.filter(s=>guests.some(g=>g.stay_id===s.id&&g.member_id===memberId));
  let previous:Stay[]=[];
  for(let day=0;day<count;day++){
   const date=new Date(Date.parse(start+'T00:00:00Z')+day*86400000).toISOString().slice(0,10);
   const tonight=mine.filter(s=>s.check_in_local.slice(0,10)<=date&&s.check_out_local.slice(0,10)>date);
   const kind=tonight.length===0?'gap':tonight.length>1?'overlap':previous.length===1&&previous[0].id!==tonight[0].id?'change':null;
   if(kind)result.push({key:`${memberId}:${date}:${kind}`,date,memberId,kind,names:(kind==='change'?[previous[0],tonight[0]]:tonight).map(s=>s.name)});
   previous=tonight;
  }
 }
 return result;
}
