import type {Row} from './seed';
export function recordsRpc(tables:Record<string,Row[]>,me:Row|undefined,canTrip:(trip:unknown)=>boolean,next:()=>string,name:string,a:Row){
 if(!['app_effective_lifecycle','app_transition_trip','app_set_activity_participation','app_confirm_day','app_save_visit','app_settle_transfer'].includes(name))return null;
 const fail=(message:string,code='42501')=>({error:{message,code}});
 const trip=tables.trips.find(t=>t.id===a.p_trip);if(!trip||!me||!canTrip(trip.id))return fail('TRIP_FORBIDDEN');
 const state=trip.manual_lifecycle??trip.lifecycle??'ongoing';
 if(name==='app_effective_lifecycle')return {data:state};
 if(name==='app_transition_trip'){
  if(a.p_action==='refresh')return {data:{state,version:trip.version}};
  if(trip.organizer_member_id!==me.id)return fail('ORGANIZER_REQUIRED');
  if(trip.version!==a.p_version)return fail('TRIP_VERSION_CONFLICT','40001');
  if(!String(a.p_reason).trim())return fail('REASON_REQUIRED','23514');
  const target=a.p_action==='complete'?'completed':a.p_action==='archive'?'archived':'wrap_up';
  tables.trip_lifecycle_events.push({id:next(),trip_id:trip.id,reason:a.p_reason,from_state:state,to_state:target});
  Object.assign(trip,{lifecycle:target,manual_lifecycle:target,version:Number(trip.version)+1});return {data:{state:target,version:trip.version}};
 }
 if(['completed','archived'].includes(String(state)))return fail('TRIP_LIFECYCLE_LOCKED');
 if(name==='app_set_activity_participation'){
  const choice=tables.activity_participation.find(c=>c.itinerary_id===a.p_item&&c.member_id===me.id);
  const row={trip_id:a.p_trip,itinerary_id:a.p_item,member_id:me.id,subgroup:a.p_group,skipped:a.p_skipped};if(choice)Object.assign(choice,row);else tables.activity_participation.push(row);return {data:null};
 }
 if(name==='app_confirm_day'){
  let n=0;for(const item of tables.trip_itinerary.filter(i=>!i.deleted_at&&i.trip_id===a.p_trip&&i.day===a.p_day&&i.item_type==='activity')){
   if(tables.activity_participation.some(c=>c.itinerary_id===item.id&&c.member_id===me.id&&c.skipped))continue;
   const source='item:'+item.id;if(tables.actual_visits.some(v=>v.trip_id===trip.id&&v.member_id===me.id&&v.source_key===source))continue;
   tables.actual_visits.push({id:next(),trip_id:trip.id,member_id:me.id,itinerary_id:item.id,source_key:source,visit_date:a.p_date,place_key:'location:'+item.location,location:item.location,lat:item.lat,lng:item.lng,private_rating:null,corrected:false});n++;
  }return {data:n};
 }
 if(name==='app_save_visit'){
  const existing=tables.actual_visits.find(v=>v.id===a.p_key);const row={private_rating:a.p_rating??null,...(a.p_clear_coordinates?{lat:null,lng:null}:{...(a.p_lat==null?{}:{lat:a.p_lat}),...(a.p_lng==null?{}:{lng:a.p_lng})}),id:a.p_key,trip_id:trip.id,member_id:me.id,visit_date:a.p_date,location:a.p_location,place_key:'location:'+a.p_location,corrected:true};if(existing)Object.assign(existing,row);else tables.actual_visits.push(row);return {data:a.p_key};
 }
 if(name==='app_settle_transfer'){
  if(!tables.trip_participants.some(p=>p.trip_id===trip.id&&p.member_id===a.p_to)||a.p_to===me.id)return fail('INVALID_TRANSFER','23514');
  const old=tables.trip_expenses.find(e=>e.settlement_key===a.p_key);
  if(old)return {data:old.id};
  const row={id:next(),trip_id:trip.id,item_name:'✔️ 結清款項',payer:me.id,participants:[a.p_to],amount:Number(a.p_amount)/100,amount_minor:a.p_amount,currency:a.p_currency,split_type:'equal',is_transfer:true,created_by:me.id,settlement_key:a.p_key};
  tables.trip_expenses.push(row);return {data:row.id};
 }
 return fail('MOCK_UNSUPPORTED');
}
