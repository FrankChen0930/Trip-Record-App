import type { SupabaseClient } from '@supabase/supabase-js';
import { uuid } from '../server/errors.ts';
import type { ItemValue, Snapshot } from '../../features/travel-mates/model.ts';
export const sharedReadSchema={type:'object',additionalProperties:false,required:['tripId'],properties:{tripId:{type:'string',format:'uuid'}}} as const;
const text={type:'string',maxLength:300};
export const sharedUpdateSchema={
 type:'object',additionalProperties:false,required:['tripId','itemId','expectedVersion','requestId','patch'],
 properties:{tripId:{type:'string',format:'uuid'},itemId:{type:'string',format:'uuid'},expectedVersion:{type:'integer',minimum:1},requestId:{type:'string',format:'uuid'},
 patch:{type:'object',additionalProperties:false,minProperties:1,properties:{status:{enum:['pending','booked','cancelled']},assignee:{type:['string','null'],format:'uuid'},
 summary:{type:'object',additionalProperties:false,minProperties:1,properties:Object.fromEntries(['name','flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','arr_local','dep_tz','arr_tz','address','description','map_url','website_url','check_in','check_out'].map(k=>[k,text]))}}}}
} as const;
export interface SharedUpdate {tripId:string;itemId:string;expectedVersion:number;requestId:string;patch:Partial<ItemValue>}
export function parseSharedInput(input:unknown,proposal:boolean):SharedUpdate|{tripId:string} {
 const fail=():never=>{throw new Error('MATES_INVALID');};
 if(!input || typeof input!=='object' || Array.isArray(input))return fail();
 const i=input as Record<string,unknown>;
 const keys:readonly string[]=proposal?sharedUpdateSchema.required:sharedReadSchema.required;
 if(Object.keys(i).some(k=>!keys.includes(k)))return fail();
 uuid(i.tripId);
 if(!proposal)return {tripId:i.tripId as string};
 uuid(i.itemId);uuid(i.requestId);
 if(!Number.isSafeInteger(i.expectedVersion) || (i.expectedVersion as number)<1)return fail();
 const patch=i.patch;
 if(!patch || typeof patch!=='object' || Array.isArray(patch) || !Object.keys(patch).length)return fail();
 const p=patch as Record<string,unknown>;
 if(Object.keys(p).some(k=>!['summary','status','assignee'].includes(k)))return fail();
 if(p.status!==undefined && (typeof p.status!=='string' || !['pending','booked','cancelled'].includes(p.status)))return fail();
 if(p.assignee!==undefined && p.assignee!==null)uuid(p.assignee);
 if(p.summary!==undefined) {
  if(!p.summary || typeof p.summary!=='object' || Array.isArray(p.summary) || !Object.keys(p.summary).length)return fail();
  const allowed=sharedUpdateSchema.properties.patch.properties.summary.properties;
  if(Object.entries(p.summary).some(([k,v])=>!Object.hasOwn(allowed,k) || typeof v!=='string' || v.length>300))return fail();
 }
 return i as unknown as SharedUpdate;
}
export interface SharedSummary {tripId:string;participants:Snapshot['participants'];planner:Snapshot['planner'];items:Snapshot['items']}
export class SharedOperations {
 private client:Pick<SupabaseClient,'rpc'>;
 private grant:string;
 constructor(client:Pick<SupabaseClient,'rpc'>,grant:string) {this.client=client;this.grant=grant;}
 async read(input:unknown):Promise<SharedSummary> {
  const i=parseSharedInput(input,false);
  const r=await this.client.rpc('app_mates_shared_summary',{p_trip:i.tripId,p_grant:this.grant});
  if(r.error)throw new Error(r.error.message);return r.data as SharedSummary;
 }
 async propose(input:unknown) {
  const i=parseSharedInput(input,true) as SharedUpdate;
  const ready=await this.client.rpc('ai_connect_proposals_supported');
  if(ready.error || !Array.isArray(ready.data) || !ready.data.includes('propose_shared_update'))throw new Error('WRITE_TOOLS_DISABLED');
  const r=await this.client.rpc('app_mates_propose',{p_trip:i.tripId,p_id:i.itemId,p_version:i.expectedVersion,p_request:i.requestId,p_patch:i.patch,p_grant:this.grant});
  if(r.error)throw new Error(r.error.message);
  return r.data as {id:string;status:string;result?:unknown};
 }
}
