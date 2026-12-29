// Deterministic Sites contract from the same inputs that MCP publishes. Synthetic examples only.
import {readFile,writeFile} from 'node:fs/promises';
import {mcpTools} from '../../lib/ai-connect/mcp.ts';
import {operations} from '../../lib/ai-connect/oauth.ts';
import {tier2Operations} from '../../lib/ai-connect/unified-input.ts';
const string={type:'string'},id={type:'string',format:'uuid'},nullableId={type:['string','null'],format:'uuid'},integer={type:'integer'},nonnegative={type:'integer',minimum:0},bool={type:'boolean'},date={type:'string',format:'date'},timestamp={type:'string',format:'date-time'},uri={type:'string',format:'uri'};
const object=(properties,required=Object.keys(properties),extra=false)=>({type:'object',additionalProperties:extra,properties,required});
const array=(items,maxItems=100)=>({type:'array',items,maxItems});
const unboundedArray=items=>({type:'array',items});
const ref=name=>({$ref:`#/$defs/${name}`});
const nullable=s=>({anyOf:[s,{type:'null'}]});
const summaryFields=Object.fromEntries(['name','flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','arr_local','dep_tz','arr_tz','address','description','map_url','website_url','check_in','check_out'].map(k=>[k,string]));
const defs={
 error:object({code:string,status:{type:'integer',minimum:400,maximum:599}}),
 participant:object({id,nickname:string}),
 planner:object({member_id:nullableId,version:nonnegative}),
 sharedItem:object({id,trip_id:id,source_id:nullableId,kind:{enum:['flight','lodging']},summary:object(summaryFields,['name']),status:{enum:['pending','booked','cancelled']},assignee:nullableId,version:{type:'integer',minimum:1}},['id','trip_id','kind','summary','status','assignee','version','source_id']),
 sharedSnapshot:object({me:id,organizer:bool,participants:unboundedArray(ref('participant')),planner:ref('planner'),items:unboundedArray(ref('sharedItem'))}),
 candidate:object({id,name:string,category:string}),
 stop:object({id,name:string,startTime:nullable(string),endTime:nullable(string),category:string}),
 fixed:object({id,name:string,type:{enum:['flight','lodging']},startLocal:string,endLocal:string,startTimezone:string,endTimezone:string}),
 createReceipt:object({authorizationId:id,tripId:id,createdIds:array(id),operation:string}),
 applied:object({status:{const:'applied'},operationId:id,tripId:id,operation:{enum:operations},tripVersion:nonnegative,createdIds:array(id),draftId:id,id,version:nonnegative,history_id:id,before:ref('sharedSnapshot'),after:ref('sharedSnapshot'),authorizationId:id,undoneOperationId:id,tripRemoved:bool},['status','operationId','tripId','operation','tripVersion']),
 legacyProposal:object({status:{const:'pending'},authorizationId:id,confirmationUrl:uri,receipt:ref('createReceipt')},['status','authorizationId','confirmationUrl']),
 sharedProposal:object({status:{enum:['pending','applied']},proposalId:id,confirmationUrl:uri,receipt:object({id,version:nonnegative,history_id:id},['history_id'])},['status','proposalId','confirmationUrl']),
};
const page=item=>object({items:array(item,50),nextCursor:nullable(string)});
const safeRowKeys=['id','name','title','category','location','day','start_time','end_time','start_date','end_date','version','import_revision','flight_no','dep_airport','arr_airport','dep_local','arr_local','dep_tz','arr_tz','address','check_in_local','check_out_local','tz'];
defs.activityRow=object(Object.fromEntries(safeRowKeys.map(k=>[k,{type:['string','number','null']} ])),[]);
defs.activityItem=object({operationId:id,operation:string,actor:object({userId:id,clientId:id}),createdAt:timestamp,status:{const:'applied'},undoOf:nullableId,undoable:bool,changes:array(object({table:string,id,before:nullable(ref('activityRow')),after:nullable(ref('activityRow'))})),collaboration:nullable(object({before:ref('sharedSnapshot'),after:ref('sharedSnapshot')}))});
const legacyActivity=object({items:array(object({batchId:id,receiptId:id,requestId:string,undoableCount:nonnegative,protectedCount:nonnegative}))});
const outputs={
 list_trips:page(object({id,name:string,startDate:nullable(date),endDate:nullable(date),timezone:nullable(string),availableOperations:array({enum:operations})})),
 get_itinerary:object({tripId:id,date,day:nonnegative,timezone:string,plan:{oneOf:[object({kind:{const:'official'}}),object({kind:{const:'draft'},id,name:string})]},timed:array(ref('stop')),timeTbd:array(ref('stop')),fixed:array(ref('fixed'))}),
 list_candidates:page(ref('candidate')),
 get_vote_summary:page(object({candidateId:id,counts:object(Object.fromEntries(['3','2','0','-1','-3'].map(k=>[k,nonnegative]))),score:integer,validVoteCount:nonnegative,eligibleCount:nonnegative})),
 list_drafts:page(object({id,name:string})),
 list_activity:{oneOf:[object({tripVersion:nonnegative,items:array(ref('activityItem'))}),legacyActivity]},
 get_shared_summary:object({tripId:id,participants:unboundedArray(ref('participant')),planner:ref('planner'),items:unboundedArray(ref('sharedItem'))}),
 propose_shared_update:ref('sharedProposal'),add_expense:ref('legacyProposal'),
 undo_action:object({authorizationId:id,tripId:id,operation:{const:'undo_action'},expiresAt:timestamp,selectedRefs:array(string),undo:object({undoableIds:array(id),noopIds:array(id),protectedRows:array(object({id,reasons:array(string)}))}),status:{const:'pending'},confirmationUrl:uri,receipt:object({},[],true)},['authorizationId','tripId','operation','expiresAt','selectedRefs','undo','status','confirmationUrl']),
};
const specs=Object.fromEntries(mcpTools.map(tool=>{
 let data=outputs[tool.name];
 if(tier2Operations.includes(tool.name)){
  const pending=object({status:{const:'pending'},authorizationId:id,operation:{const:tool.name},tripId:tool.name==='create_trip'?{type:'null'}:id,content:tool.inputSchema,expiresAt:timestamp,confirmationUrl:uri});
  data={oneOf:[ref('applied'),pending]};
 }
 if(!data)throw new Error(`Missing output schema: ${tool.name}`);
 const outputSchema={oneOf:[object({ok:{const:true},data,requestId:id},['ok','data']),object({ok:{const:false},error:ref('error'),requestId:id},['ok','error'])]};
 return [tool.name,{inputSchema:tool.inputSchema,httpRequestSchema:object({operation:{const:tool.name},input:tool.inputSchema}),outputSchema}];
}));
const schema={$schema:'https://json-schema.org/draft/2020-12/schema',title:'Travel Record Sites v5 / MCP contracts',description:'Select operations[name].inputSchema or outputSchema, with these $defs. HTTP adds requestId; MCP serializes the same envelope as text. SharedItem includes nullable source_id from migration 08. appOnly describes App-confirmed tidy RPCs; they are neither AI operations nor OAuth scopes. undo_action is legacy only and is not advertised after migration 07. Activity includes at most 100 events; read pages at most 50.', $defs:defs,operations:specs,
 appOnly:{
  app_mates_tidy_preview:{inputSchema:object({p_trip:id}),outputSchema:unboundedArray(object({kind:{enum:['flight','lodging']},source_id:id,summary:object(summaryFields,['name']),status:{const:'pending'},token:string}))},
  app_mates_tidy:{inputSchema:object({p_trip:id,p_preview:unboundedArray(object({kind:{enum:['flight','lodging']},source_id:id,summary:object(summaryFields,['name']),status:{const:'pending'},token:string})),p_request:id}),outputSchema:object({item_ids:unboundedArray(id)})}
 },
 oauth:{tokenResponse:object({access_token:{type:'string',pattern:'^[A-Za-z0-9_-]{43}$'},refresh_token:{type:'string',pattern:'^[A-Za-z0-9_-]{43}$'},token_type:{const:'Bearer'},expires_in:{const:300},scope:string}),error:object({error:string})}};
await writeFile(new URL('../../docs/launch/SITES_V5_SCHEMAS.json',import.meta.url),JSON.stringify(schema,null,2)+'\n');
console.log(`SITES_V5_SCHEMAS: ${Object.keys(specs).length} operations`);

// The Markdown is the single handoff document; keep a complete compact schema appendix in it.
const specPath=new URL('../../docs/launch/SITES_V5_SPEC.md',import.meta.url);
const start='<!-- BEGIN GENERATED SCHEMAS -->',end='<!-- END GENERATED SCHEMAS -->';
const spec=await readFile(specPath,'utf8');
const appendix=`${start}\n\n\`\`\`json\n${JSON.stringify(schema)}\n\`\`\`\n\n${end}`;
const a=spec.indexOf(start),b=spec.indexOf(end);
if(a<0 || b<a)throw new Error('Missing Sites schema appendix markers');
await writeFile(specPath,spec.slice(0,a)+appendix+spec.slice(b+end.length));
