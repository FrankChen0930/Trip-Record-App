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

/** Conservative shared-text policy. Server repeats it before retaining any payload. */
export function normalizePublicUrl(value:string,map=false):string {
 if(!value)return '';
 const error=()=>new Error('請使用公開網站首頁或無參數的 Google Maps search/place 連結。');
 if(value.length>300)throw error();
 if(map) {
  if(!/^https:\/\/(www\.)?google\.com\/maps\/(search|place)\/[A-Za-z一-龥][A-Za-z一-龥 _+.,-]{0,150}\/?$/.test(value))throw error();
  return value;
 }
 if(!/^https:\/\/[a-zA-Z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+){1,3}\/?$/.test(value) || /manage|order|reservation|account|login|auth|checkout|payment|secure|token|session|admin|private/i.test(value))throw error();
 const u=new URL(value);
 if(value.replace(/^https:\/\//,'').replace(/\/$/,'').split('.').some(label=>label.length>63 || !/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/.test(label) || /^[a-f0-9]{8,}$/i.test(label) || (label.length>=12 && /[A-Za-z]/.test(label) && /[0-9]/.test(label)) || (label.length>=12 && /[a-z]/.test(label) && /[A-Z]/.test(label)) || label.length>=24))throw error();
 return u.origin+'/';
}
export function validateSummary(kind:Kind,summary:Record<string,string>):Record<string,string> {
 const allowed=kind==='flight'?['name','flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','arr_local','dep_tz','arr_tz']:['name','address','description','map_url','website_url','check_in','check_out'];
 const normalized={...summary};
 const fail=()=>new Error('摘要不可包含個資、私人訂單或付款資料；機場限 3–4 個英文字母、航廈限 8 個英數字。');
 if(!summary.name?.trim() || summary.name.length>100 || /[|｜]/.test(summary.name))throw fail();
 for(const [key,v] of Object.entries(summary)) {
  if(!allowed.includes(key) || typeof v!=='string' || v.length>300 || /[\x00-\x1f\x7f]/.test(v))throw fail();
  if(key==='map_url' || key==='website_url') {normalized[key]=normalizePublicUrl(v,key==='map_url');continue;}
  if(/@|https?:\/\/|www\.|[0-9]{7}|[A-Z][0-9]{8}|passport|護照|訂位代碼|訂單編號|booking.?code|qr.?code|credit.?card|信用卡/i.test(v))throw fail();
  if(['name','address','description'].includes(key) && (/([0-9][ ()+./-]*){8}|[A-Z][0-9]{7,}|booking|order|confirmation|PNR|訂位|訂單|確認碼|付款|刷卡|信用卡|NT\$|[$€£¥₩]|(USD|TWD|NTD|JPY|KRW|EUR|GBP)\s*[0-9]|[0-9]\s*(元|圓|USD|TWD|NTD|JPY|KRW|EUR|GBP)|[A-Za-z0-9_-]{16,}/i.test(v) || v.split(/[^A-Za-z0-9]/).some(w=>w.length>=10 && /[A-Za-z]/.test(w) && /[0-9]/.test(w))))throw fail();
  if((['dep_terminal','arr_terminal'].includes(key) && !/^[A-Za-z0-9]{0,8}$/.test(v)) || (['dep_airport','arr_airport'].includes(key) && !/^[A-Za-z]{3,4}$/.test(v)) || (key==='flight_no' && !/^[A-Za-z0-9]{2,8}$/.test(v)))throw fail();
 }
 return normalized;
}
