import { readOperations } from '../../lib/ai-ops/contracts.ts';
const page={limit:{type:'integer',minimum:1,maximum:50},cursor:{type:'string'}};
export const tools=readOperations.map(name=>({name,description:`合成測試唯讀 ${name}`,inputSchema:{
 type:'object',additionalProperties:false,
 properties:name==='get_itinerary'?{tripId:{type:'string',format:'uuid'},day:{type:'integer',minimum:0},date:{type:'string'},draft:{type:'object',additionalProperties:false,required:['id','name'],properties:{id:{type:'string',format:'uuid'},name:{type:'string'}}}}:
 {...(name==='list_trips'?{}:{tripId:{type:'string',format:'uuid'}}),...page},
 required:name==='list_trips'?[]:['tripId'],
},annotations:{readOnlyHint:true,destructiveHint:false}}));
