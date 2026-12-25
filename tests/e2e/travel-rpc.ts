import type { Row } from './seed';
/** UI rehearsal only. PostgreSQL policies/transactions are exercised separately in PGlite. */
export function travelRpc(tables:Record<string,Row[]>, me:Row|undefined, canTrip:(trip:unknown)=>boolean, next:()=>string, name:string, a:Row) {
 const fail=(message:string,code='42501')=>({error:{message,code}});
 if(!name.startsWith('app_save_travel')&&!name.startsWith('app_travel_booking')&&!name.startsWith('app_record_booking')&&!name.startsWith('app_decide_booking')) return null;
 if(!me)return fail('AUTH_REQUIRED');
 const kind=String(a.p_kind),table=kind==='flight'?'flight_segments':kind==='stay'?'lodging_stays':'wallet_items';
 const link=kind==='flight'?'flight_segment_passengers':kind==='stay'?'lodging_stay_members':'wallet_item_holders';
 const key=kind==='flight'?'segment_id':kind==='stay'?'stay_id':'wallet_item_id';
 if(name==='app_travel_booking_members') {
  const row=tables[table].find(r=>r.id===a.p_id);
  if(!row||!canTrip(row.trip_id)||(kind!=='stay'&&row.created_by!==me.id))return fail('TRAVEL_FORBIDDEN');
  return {data:tables[link].filter(r=>r[key]===row.id).map(r=>r.member_id)};
 }
 if(name==='app_save_travel_booking') {
  const input=a.p_input as Row,previous=tables[table].find(r=>r.id===a.p_id);
  if(!canTrip(input.trip_id)||(a.p_id&&(!previous||(kind!=='stay'&&previous.created_by!==me.id))))return fail('TRAVEL_FORBIDDEN');
  if(previous&&previous.version!==a.p_version)return fail('資料已被他人更新，請重新整理','40001');
  const defaults=kind==='wallet'?{reservation_status:'draft',payment_status:'unpaid',ticket_status:'not_received',use_local:null,tz:null}:{};
  const row:Row={...defaults,...previous,...input,id:previous?.id??next(),created_by:previous?.created_by??me.id,version:Number(previous?.version??0)+1};
  if(previous)Object.assign(previous,row);else tables[table].push(row);
  tables[link]=tables[link].filter(r=>r[key]!==row.id);
  for(const member_id of a.p_members as string[])tables[link].push({[key]:row.id,member_id});
  if(kind!=='wallet'&&!tables.travel_timeline_refs.some(r=>r.ref_id===row.id))tables.travel_timeline_refs.push({trip_id:row.trip_id,ref_id:row.id,ref_type:kind==='flight'?'flight_segment':'lodging_stay'});
  return {data:row};
 }
 if(name==='app_record_booking_payment') {
  if(!canTrip(a.p_trip))return fail('PAYMENT_FORBIDDEN');
  const previous=tables.booking_payment_events.find(e=>e.id===a.p_event);
  if(previous)return {data:previous.id};
  tables.booking_payment_events.push({id:a.p_event,trip_id:a.p_trip,ref_type:a.p_ref_type,ref_id:a.p_ref_id,created_by:me.id,phase:a.p_phase,amount_minor:a.p_amount,currency:a.p_currency,total_minor:a.p_total,payer_member_id:a.p_payer,participant_ids:a.p_participants,fx_rate_to_base:a.p_fx,fx_recorded_at:a.p_fx?'2027-01-16T00:00:00Z':null,decision:'later',created_at:new Date().toISOString()});return {data:a.p_event};
 }
 if(name==='app_decide_booking_payment') {
  const e=tables.booking_payment_events.find(r=>r.id===a.p_event);if(!e||e.created_by!==me.id||!canTrip(e.trip_id))return fail('PAYMENT_FORBIDDEN');
  let exp=tables.trip_expenses.find(r=>r.payment_event_id===e.id);
  if(exp&&a.p_decision!=='accept')return fail('PAYMENT_ALREADY_ACCOUNTED');
  if(a.p_decision==='accept'&&!exp){exp={id:next(),trip_id:e.trip_id,item_name:'訂單訂金',amount:e.currency==='KRW'?e.amount_minor:Number(e.amount_minor)/100,amount_minor:String(e.amount_minor),currency:e.currency,kind:'actual',category:'other',custom_label:'',payer:e.payer_member_id,participants:e.participant_ids,split_type:'equal',split_details:null,is_transfer:false,created_by:me.id,payment_event_id:e.id,fx_rate_to_base:e.fx_rate_to_base,fx_source:e.fx_rate_to_base?'manual':'none',fx_recorded_at:e.fx_recorded_at};tables.trip_expenses.push(exp);}
  e.decision=a.p_decision;return {data:exp?.id??null};
 }
 return null;
}
