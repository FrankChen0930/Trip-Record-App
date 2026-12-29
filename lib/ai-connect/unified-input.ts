import { proposalSchemas } from './create-input.ts';
const text={type:'string',minLength:1,maxLength:128} as const;
const uuid={type:'string',format:'uuid'} as const;
const version={type:'integer',minimum:0,maximum:2147483647} as const;
const scope={type:'object',additionalProperties:false,required:['tripId','requestId'],properties:{tripId:uuid,requestId:text,expectedVersion:version}} as const;
const time={type:'string',pattern:'^([01][0-9]|2[0-3]):[0-5][0-9]$'} as const;
const item={type:'object',additionalProperties:false,required:['name','day','start','end'],properties:{name:{type:'string',minLength:1,maxLength:300},day:{type:'integer',minimum:0,maximum:9999},start:time,end:time}} as const;
const object=(properties:Record<string,unknown>,required:string[])=>({type:'object',additionalProperties:false,properties,required});
export const tier2Operations=['create_trip','add_flight','update_flight','add_lodging','update_lodging','assign_owner','claim_owner','set_planner','set_booking_status','add_candidates','create_plan_draft','add_itinerary_item','update_itinerary_item','undo_operation'] as const;
export const unifiedSchemas: Record<string, ReturnType<typeof object>>={
 ...Object.fromEntries(Object.entries(proposalSchemas).filter(([op])=>op!=='add_expense').map(([op,s])=>[op,{...s,properties:{...s.properties,...(op!=='create_trip'?{scope}:{})},required:[...s.required]}])),
 update_flight:object({scope,itemId:uuid,expectedVersion:version,flight:proposalSchemas.add_flight.properties.flight},['scope','itemId','expectedVersion','flight']),
 update_lodging:object({scope,itemId:uuid,expectedVersion:version,lodging:proposalSchemas.add_lodging.properties.lodging},['scope','itemId','expectedVersion','lodging']),
 assign_owner:object({scope,itemId:uuid,expectedVersion:version,memberId:{type:['string','null'],format:'uuid'}},['scope','itemId','expectedVersion','memberId']),
 claim_owner:object({scope,itemId:uuid,expectedVersion:version},['scope','itemId','expectedVersion']),
 set_planner:object({scope,expectedVersion:version,memberId:{type:['string','null'],format:'uuid'}},['scope','expectedVersion','memberId']),
 set_booking_status:object({scope,itemId:uuid,expectedVersion:version,status:{type:'string',enum:['pending','booked','cancelled']}},['scope','itemId','expectedVersion','status']),
 add_itinerary_item:object({scope,item},['scope','item']),
 update_itinerary_item:object({scope,itemId:uuid,expectedVersion:version,item},['scope','itemId','expectedVersion','item']),
 undo_operation:object({scope,operationId:uuid},['scope','operationId']),
};
