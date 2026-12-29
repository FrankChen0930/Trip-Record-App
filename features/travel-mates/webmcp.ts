import { parseSharedInput, sharedUpdateSchema } from '../../lib/ai-ops/shared.ts';
import { captureSessionOperation, type SessionOperation } from '../auth/sessionBoundary.ts';
import type { ItemValue } from './model.ts';
interface Tool {
 naturalLanguageProperties?:{description:string;inputSchema:object;outputSchema:object};
 name:string;description:string;inputSchema:object;annotations:{readOnlyHint:boolean};
 execute:(input:unknown)=>Promise<unknown>;
}
export interface ModelContext {
 registerTool?:(tool:Tool,options?:{signal:AbortSignal})=>unknown;
 unregisterTool?:(name:string)=>unknown;
 provideContext?:(context:{tools:Tool[]})=>unknown;
 clearContext?:()=>unknown;
}
interface MatesToolsApi {
 shared:(trip:string,op:SessionOperation)=>Promise<unknown>;
 propose:(trip:string,id:string,version:number,request:string,patch:Partial<ItemValue>,op:SessionOperation)=>Promise<{id:string;status:string}>;
}
/** Optional navigator draft adapter. Session changes invalidate retained callbacks immediately.
 * No tokens or pending proposal payloads are persisted in browser storage. */
export function installMatesTools(nav:{modelContext?:ModelContext;toolManager?:ModelContext},tripId:string,api:MatesToolsApi,origin:string,op=captureSessionOperation()) {
 let context:ModelContext|undefined;
 try {context=nav.modelContext??nav.toolManager;} catch {return ()=>{};}
 if(!context || (!context.registerTool && !context.provideContext))return ()=>{};
 const abort=new AbortController(),drafts=new Set<string>(),names:string[]=[];
 let active=true;
 const assert=()=>{op.assert();if(!active || abort.signal.aborted)throw new Error('SESSION_CHANGED');};
 const run=async<T>(fn:()=>Promise<T>)=>{assert();const r=await op.run(fn);assert();return r;};
 const empty={type:'object',additionalProperties:false,properties:{}};
 const noArgs=(i:unknown)=>{if(!i || typeof i!=='object' || Array.isArray(i) || Object.keys(i).length)throw new Error('MATES_INVALID');};
 const tools:Tool[]=[
  {name:'get_shared_summary',description:'讀取目前登入旅伴的本趟共享航班、住宿及分工。',inputSchema:empty,annotations:{readOnlyHint:true},execute:async i=>{noArgs(i);return run(()=>api.shared(tripId,op));}},
  {name:'list_assignments',description:'列出本趟共享項目的分工。',inputSchema:empty,annotations:{readOnlyHint:true},execute:async i=>{
   noArgs(i);const data=await run(()=>api.shared(tripId,op)) as {items:{id:string;summary:{name:string};assignee:string|null}[];participants:unknown};
   return {participants:data.participants,items:data.items.map(v=>({id:v.id,name:v.summary.name,assignee:v.assignee}))};
  }},
  {name:'propose_shared_update',description:'提出本趟既有共享航班或住宿更新；回傳 App 差異預覽，必須由本人確認。',inputSchema:{...sharedUpdateSchema,required:sharedUpdateSchema.required.filter(k=>k!=='tripId'),properties:Object.fromEntries(Object.entries(sharedUpdateSchema.properties).filter(([k])=>k!=='tripId'))},annotations:{readOnlyHint:false},execute:async input=>{
   if(!input || typeof input!=='object' || Array.isArray(input) || 'tripId' in input)throw new Error('MATES_INVALID');
   const i=parseSharedInput({...input,tripId},true) as {itemId:string;expectedVersion:number;requestId:string;patch:Partial<ItemValue>};
   const p=await run(()=>api.propose(tripId,i.itemId,i.expectedVersion,i.requestId,i.patch,op));
   drafts.add(p.id);
   return {status:p.status,proposalId:p.id,confirmationUrl:`${origin}/trip/${tripId}/shared-proposals/${p.id}`};
  }},
 ];
 const guarded=(fn:()=>unknown)=>{try {void Promise.resolve(fn()).catch(()=>{});}catch { /* Unsupported draft: App form remains available. */ }};
 const cleanup=()=>{
  if(!active)return;active=false;abort.abort();drafts.clear();
  op.signal.removeEventListener('abort',cleanup);
  if(context?.unregisterTool)for(const name of names)guarded(()=>context!.unregisterTool!(name));
  else if(context?.clearContext)guarded(()=>context!.clearContext!());
 };
 op.signal.addEventListener('abort',cleanup,{once:true});
 if(op.signal.aborted) {cleanup();return cleanup;}
 if(context.registerTool)for(const tool of tools) {tool.naturalLanguageProperties={description:tool.description,inputSchema:tool.inputSchema,outputSchema:{type:'object'}};names.push(tool.name);guarded(()=>context!.registerTool!(tool,{signal:abort.signal}));}
 else if(context.provideContext)guarded(()=>context!.provideContext!({tools}));
 return cleanup;
}
