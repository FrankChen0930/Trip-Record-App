import type {Row} from './seed';
const tabs:Record<string,string>={candidate:'trip_bucket_list',itinerary:'trip_itinerary',memo:'trip_memos',expense:'trip_expenses',wallet:'wallet_items'};
export function recycleRpc(tables:Record<string,Row[]>,me:Row|undefined,canTrip:(trip:unknown)=>boolean,next:()=>string,name:string,a:Row) {
 if(!['app_recycle_list','app_recycle_write','app_restore_plan_snapshot'].includes(name))return null;
 const fail=(message:string,code='42501')=>({error:{message,code}});
 const tab=tabs[String(a.p_kind)],row=tables[tab]?.find(r=>r.id===a.p_id);
 const trip=tables.trips.find(t=>t.id===(name==='app_recycle_write'?row?.trip_id:a.p_trip));
 if(!me||!trip||!canTrip(trip.id)||['completed','archived'].includes(String(trip.manual_lifecycle??trip.lifecycle)))return fail('RECYCLE_FORBIDDEN');
 const allowed=(kind:string,r:Row)=>kind==='memo'?r.member_id==null||r.member_id===me.id:['expense','wallet'].includes(kind)?r.created_by===me.id:kind==='itinerary'?r.item_type==='activity':true;
 if(name==='app_recycle_list') return {data:Object.entries(tabs).flatMap(([kind,t])=>tables[t].filter(r=>r.trip_id===trip.id&&r.deleted_at&&Date.parse(String(r.deleted_at))+30*86400000>Date.now()&&allowed(kind,r)).map(r=>({id:r.id,kind,title:r.title??r.location??r.item_name??'未命名',deleted_at:r.deleted_at,expires_at:new Date(Date.parse(String(r.deleted_at))+30*86400000).toISOString()})))};
 if(trip.version!==a.p_version)return fail('TRIP_VERSION_CONFLICT','40001');
 if(name==='app_restore_plan_snapshot') {
  if(trip.organizer_member_id!==me.id)return fail('ORGANIZER_REQUIRED');
  const s=tables.trip_plan_snapshots.find(s=>s.id===a.p_snapshot&&s.trip_id===trip.id);if(!s)return fail('SNAPSHOT_NOT_FOUND');
  const items=s.items as Row[];
  if(items.some(i=>i.candidate_id&&!tables.trip_bucket_list.some(c=>c.id===i.candidate_id&&!c.deleted_at)))return fail('RECYCLE_PARENT_DELETED');
  const pid=next(),current=structuredClone(tables.trip_itinerary.filter(i=>i.plan_id===trip.active_plan_id&&!i.deleted_at&&i.item_type==='activity'));
  const created_at=new Date().toISOString();
  tables.trip_plan_snapshots.push({id:next(),trip_id:trip.id,plan_id:trip.active_plan_id,version:trip.version,items:current,created_at});
  tables.trip_plans.push({id:pid,trip_id:trip.id,name:'復原 '+pid});
  for(const i of items.filter(i=>!i.deleted_at&&i.item_type==='activity'))tables.trip_itinerary.push({...structuredClone(i),id:next(),plan_id:pid,deleted_at:null,deleted_by:null});
  trip.active_plan_id=pid;trip.version=Number(trip.version)+1;
  const id=next();tables.trip_plan_snapshots.push({id,trip_id:trip.id,plan_id:pid,version:trip.version,items:structuredClone(tables.trip_itinerary.filter(i=>i.plan_id===pid)),restored_from:s.id,created_at});
  return {data:{id,version:trip.version,plan_id:pid}};
 }
 if(!row||!allowed(String(a.p_kind),row))return fail('RECYCLE_FORBIDDEN');
 if(a.p_action==='restore'&&(!row.deleted_at||Date.parse(String(row.deleted_at))+30*86400000<=Date.now()))return fail('RECYCLE_EXPIRED_OR_ACTIVE');
 if(a.p_kind==='candidate'&&tables.trip_itinerary.some(i=>i.candidate_id===row.id&&!i.deleted_at))return fail('RECYCLE_REFERENCED');
 if(a.p_kind==='itinerary'&&(tables.actual_visits.some(v=>v.itinerary_id===row.id)||tables.activity_participation.some(v=>v.itinerary_id===row.id)))return fail('RECYCLE_REFERENCED');
 if(a.p_kind==='wallet'&&(row.payment_status!=='unpaid'||row.ref_id||row.ticket_status==='used'||tables.booking_payment_events.some(e=>e.ref_id===row.id)))return fail('RECYCLE_PAYMENT_LOCKED');
 if(a.p_kind==='expense'&&(row.payment_event_id||row.is_transfer||row.settlement_key||tables.trip_expenses.some(e=>e.trip_id===trip.id&&(e.is_transfer||e.settlement_key))))return fail('RECYCLE_PAYMENT_LOCKED');
 if(a.p_kind==='itinerary'&&row.candidate_id&&tables.trip_bucket_list.some(c=>c.id===row.candidate_id&&c.deleted_at))return fail('RECYCLE_PARENT_DELETED');
 Object.assign(row,{deleted_at:a.p_action==='delete'?new Date().toISOString():null,deleted_by:a.p_action==='delete'?me.id:null});
 trip.version=Number(trip.version)+1;return {data:{id:row.id,version:trip.version}};
}
