import type { Flight, Stay } from '../travel/types.ts';
export type Kind = 'flight' | 'lodging';
export type Status = 'pending' | 'booked' | 'cancelled';
export const statuses: Record<Status,string> = {pending:'待確認',booked:'已預訂',cancelled:'已取消'};
export interface ItemValue {kind:Kind;summary:Record<string,string>;status:Status;assignee:string|null}
export interface SharedItem extends ItemValue {id:string;trip_id:string;version:number}
export const summaryLabels:Record<string,string>={name:'名稱',flight_no:'航班號',dep_airport:'出發機場',arr_airport:'抵達機場',dep_terminal:'出發航廈',arr_terminal:'抵達航廈',dep_local:'出發當地時間',arr_local:'抵達當地時間',dep_tz:'出發時區',arr_tz:'抵達時區',address:'地址',description:'公開介紹',map_url:'地圖連結',website_url:'網站介紹',check_in:'入住日期',check_out:'退房日期'};
export interface History {id:string;entity_id:string;entity_kind:'item'|'planner';actor:string;origin:string;confirmed_at:string;before:(SharedItem & {member_id?:string|null})|null;after:SharedItem & {member_id?:string|null}}
export interface Snapshot {
 me:string;organizer:boolean;participants:{id:string;nickname:string}[];
 planner:{member_id:string|null;version:number};items:SharedItem[];history:History[];
 invites:{id:string;expires_at:string;used_count:number;revoked_at:string|null}[];
}
export interface PasteLine {kind:Kind;name:string;status:Status;assignment:'me'|'none'|'keep';candidates:SharedItem[]}
export function parsePaste(text:string,items:SharedItem[]):PasteLine[] {
 if(text.length>6000) throw new Error('一次最多貼上 20 行、6000 字。');
 const lines=text.trim().split(/\r?\n/).filter(s=>s.trim());
 if(!lines.length || lines.length>20) throw new Error('請貼上 1 至 20 行整理結果。');
 return lines.map((line,i)=>{
  const parts=line.split(/[｜|]/).map(s=>s.trim());
  const [label,name,state,assignment]=parts;
  const kind:Kind|undefined=label==='住宿'?'lodging':label==='航班'?'flight':undefined;
  const status=Object.entries(statuses).find(([,v])=>v===state)?.[0] as Status|undefined;
  const a=assignment==='我負責'?'me':assignment==='待指派'?'none':assignment==='保持負責人'?'keep':undefined;
  if(parts.length!==4 || !kind || !name || !status || !a) throw new Error(`第 ${i+1} 行格式不符，請使用「住宿｜原飯店名稱｜已預訂｜我負責」。`);
  return {kind,name,status,assignment:a,candidates:items.filter(item=>item.kind===kind && item.summary.name.normalize('NFKC').trim()===name.normalize('NFKC').trim())};
 });
}
export function pasteValue(line:PasteLine,item:SharedItem,me:string):ItemValue {
 if(!line.candidates.some(c=>c.id===item.id)) throw new Error('請選擇比對的原項目。');
 return {kind:item.kind,summary:{...item.summary},status:line.status,assignee:line.assignment==='me'?me:line.assignment==='none'?null:item.assignee};
}
export function promptFor(items:SharedItem[]) {
 return '請只整理以下本趟共同行程。每行格式：住宿或航班｜原名稱｜待確認或已預訂或已取消｜我負責或待指派或保持負責人。保留原名稱；不新增、不推斷已預訂，不加個資或私人訂單。\n'+items.map(i=>`${i.kind==='lodging'?'住宿':'航班'}｜${i.summary.name}｜${statuses[i.status]}｜保持負責人`).join('\n');
}
/** Allowlist only. Never copy notes, links, prices, passenger names or private details. */
export function flightSummary(f:Flight):Record<string,string> {
 return {name:f.flight_no??'航班',flight_no:f.flight_no??'',dep_airport:f.dep_airport??'',arr_airport:f.arr_airport??'',dep_terminal:f.dep_terminal??'',arr_terminal:f.arr_terminal??'',dep_local:f.dep_local.slice(0,19).replace(' ','T'),arr_local:f.arr_local.slice(0,19).replace(' ','T'),dep_tz:f.dep_tz,arr_tz:f.arr_tz};
}
export function lodgingSummary(s:Stay):Record<string,string> {
 return {name:s.name,address:s.address??'',check_in:s.check_in_local.slice(0,10),check_out:s.check_out_local.slice(0,10),description:'',map_url:'',website_url:''};
}
export function itemValue(item:SharedItem):ItemValue { return {kind:item.kind,summary:item.summary,status:item.status,assignee:item.assignee}; }

export function itemOnDate(item:SharedItem,date:string) {
 if(item.kind==='lodging')return item.summary.check_in<=date && date<item.summary.check_out;
 const dep=item.summary.dep_local.slice(0,10),arr=item.summary.arr_local.slice(0,10);
 return (dep<arr?dep:arr)<=date && date<=(dep<arr?arr:dep);
}
