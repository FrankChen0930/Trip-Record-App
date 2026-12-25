export type RecordState = 'planning' | 'ongoing' | 'wrap_up' | 'completed' | 'archived';
export const stateLabels: Record<RecordState,string> = {planning:'規劃中',ongoing:'旅行中',wrap_up:'整理中',completed:'已完成',archived:'已封存'};
export interface Visit {id:string;trip_id:string;member_id:string;source_key:string;visit_date:string;place_key:string;location:string;lat:number|null;lng:number|null;private_rating:number|null;corrected:boolean}
export interface Participation {itinerary_id:string;member_id:string;subgroup:string;skipped:boolean}
export interface Activity {id:string;location:string;start_time?:string|null;end_time?:string|null}
export function visitSummary(visits: readonly Visit[]) {
 return {places:new Set(visits.map(v=>v.place_key)).size,visits:visits.length};
}
/** Only a person's actual overlapping intervals warn, never assume a duration. */
export function overlapWarnings(items: readonly Activity[],choices: readonly Participation[],memberId:string) {
 const participating=items.filter(i=>!choices.some(c=>c.itinerary_id===i.id&&c.member_id===memberId&&c.skipped));
 const warnings:string[]=[];
 for(let a=0;a<participating.length;a++)for(let b=a+1;b<participating.length;b++){
  const x=participating[a],y=participating[b];
  if(x.start_time&&x.end_time&&y.start_time&&y.end_time&&x.start_time<y.end_time&&y.start_time<x.end_time)warnings.push(`${x.location}與${y.location}時間重疊`);
 }
 return warnings;
}

export function recordError(message:string):string {
 if(message.includes('VERSION_CONFLICT'))return '旅程已被他人更新，請重新整理後再試。';
 if(message.includes('LIFECYCLE_LOCKED'))return '旅程已鎖定，請由主辦人重開後再修改。';
 if(message.includes('REASON_REQUIRED'))return '請填寫狀態變更原因。';
 if(message.includes('TIMEZONE'))return '請填寫有效的 IANA 時區與變更原因。';
 if(message.includes('FORBIDDEN')||message.includes('ORGANIZER_REQUIRED'))return '目前沒有此操作權限，請重新確認同行資格。';
 return '無法儲存紀錄，請重新整理後再試。';
}
