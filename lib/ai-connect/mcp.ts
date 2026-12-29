import { sharedReadSchema, sharedUpdateSchema } from '../ai-ops/shared.ts';
import { proposalSchemas } from './create-input.ts';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { ConnectionResolver } from './handler.ts';
import { authorizedConnection, runOperation, operationError } from './operations.ts';
import { checkRequest, json } from './http-common.ts';
import { oauthConfig, OAuthError, operations, writeOperations } from './oauth.ts';
const text={type:'string'}, uuid={type:'string',format:'uuid'}, page={limit:{type:'integer',minimum:1,maximum:50},cursor:text};
const scope={type:'object',additionalProperties:false,required:['tripId','requestId'],properties:{tripId:uuid,requestId:text,expectedVersion:text}};
export const mcpTools=operations.map(name=>{
 let properties: Record<string,unknown>={tripId:uuid,...page},required=['tripId'];
 if(name==='list_trips') {properties=page;required=[];}
 if(name==='get_itinerary') properties={tripId:uuid,day:{type:'integer',minimum:0},date:text,draft:{type:'object',additionalProperties:false,required:['id','name'],properties:{id:uuid,name:text}}};
 if(name==='list_activity') properties={tripId:uuid,onlyOwnUndoableImportBatches:{type:'boolean',const:true}};
 if(name==='add_candidates') {properties={scope,candidates:{type:'array',minItems:1,maxItems:100,items:{type:'object',additionalProperties:false,required:['clientRef','name','category'],properties:{clientRef:text,name:text,category:text}}},selectedRefs:{type:'array',items:text,maxItems:100}};required=['scope','candidates','selectedRefs'];}
 if(name==='create_plan_draft') {properties={scope,name:text,active:{type:'boolean',const:false},placements:{type:'array',minItems:1,maxItems:100,items:{type:'object',additionalProperties:false,required:['candidateId','day','start','end'],properties:{candidateId:uuid,day:{type:'integer',minimum:0},start:text,end:text}}}};required=['scope','name','active','placements'];}
 if(name==='undo_action') {properties={scope,batchId:uuid,receiptId:uuid};required=['scope','batchId','receiptId'];}
 if(name in proposalSchemas) {const schema=proposalSchemas[name as keyof typeof proposalSchemas];properties=schema.properties;required=[...schema.required];}
 if(name==='get_shared_summary' || name==='propose_shared_update') {const schema=name==='get_shared_summary'?sharedReadSchema:sharedUpdateSchema;properties=schema.properties;required=[...schema.required];}
 return {name,description:(writeOperations as readonly string[]).includes(name)?'建立待確認提案；請本人開啟 App 確認連結後執行。':`讀取 ${name}`,inputSchema:{type:'object' as const,additionalProperties:false,properties,required},annotations:{readOnlyHint:!(writeOperations as readonly string[]).includes(name),destructiveHint:false}};
});
export function mcpHandler(resolver: ConnectionResolver) {
 return async(request: Request): Promise<Response>=>{
  let server: Server|undefined;
  try {
   const config=oauthConfig();checkRequest(request,config);
   const connection=await authorizedConnection(request,resolver);
   if(request.method!=='POST') return new Response(null,{status:405,headers:{Allow:'POST'}});
   let operationHandled=false;
   server=new Server({name:'travel-record',version:'1.0.0'},{capabilities:{tools:{}}});
   server.setRequestHandler(ListToolsRequestSchema,async()=>{
    operationHandled=true;
    const available=process.env.AI_CONNECT_WRITES_ENABLED==='true' && connection.client?await connection.client.rpc('ai_connect_proposals_supported'):null;
    const usable=Array.isArray(available?.data)?available.data:[];
    const result={tools:mcpTools.filter(t=>(connection.grant.operations??[]).includes(t.name) && (!(writeOperations as readonly string[]).includes(t.name) || (process.env.AI_CONNECT_WRITES_ENABLED==='true' && (t.name==='undo_action'?usable.includes('add_candidates'):usable.includes(t.name)))))};
    await connection.recheck();return result;
   });
   server.setRequestHandler(CallToolRequestSchema,async r=>{
    operationHandled=true;
    try {const result=await runOperation(connection,r.params.name,r.params.arguments??{},config.issuer);return {content:[{type:'text',text:JSON.stringify(result)}],isError:!result.ok};}
    catch(e) {return {content:[{type:'text',text:JSON.stringify({ok:false,error:operationError(e)})}],isError:true};}
   });
   const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:16384});
   await server.connect(transport);
   const response=await transport.handleRequest(request);
   // JSON responses are complete before close; no state or long-lived SSE survives a request.
   await server.close();
   // Tool handlers recheck after their result, preserving their existing error envelopes.
   // Protocol requests (e.g. initialize) also need one final fresh check.
   if(!operationHandled) await connection.recheck();
   return response;
  } catch(e) {
   await server?.close();const status=e instanceof OAuthError?e.status:503;
   const response=json({error:e instanceof OAuthError?e.code:'temporarily_unavailable'},status);
   if(status===401) response.headers.set('WWW-Authenticate',`Bearer resource_metadata="${process.env.AI_CONNECT_ORIGIN}/.well-known/oauth-protected-resource"`);return response;
  }
 };
}
