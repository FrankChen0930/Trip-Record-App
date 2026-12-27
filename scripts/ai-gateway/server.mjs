import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { parseInput } from '../../lib/ai-ops/service.ts';
import { readOperations, futureOperations } from '../../lib/ai-ops/contracts.ts';
import { connections, refusal } from './auth.mjs';
import { tools } from './tools.mjs';
export function assertTestEnvironment(env=process.env) {
 if(env.NODE_ENV==='production' || env.VERCEL_ENV || env.TRIP_RECORD_EXPECTED_ENV==='production') throw new Error('TEST_DEVELOPMENT_ONLY');
}
export async function createSource(mode) {
 assertTestEnvironment();
 if(mode==='mock') return (await import('./source-mock.ts')).mockSource();
 if(mode==='p') return (await import('./source-p.mjs')).pSource();
 throw new Error('TEST_SOURCE_REQUIRED');
}
async function body(req) {
 let size=0, text='';
 for await(const chunk of req) {size+=chunk.length;if(size>16384) throw new Error('INPUT');text+=chunk;}
 return JSON.parse(text);
}
/** Test authorization only; both transports call the same internal fixture/session adapter.
 * Real App MCP authorization is intentionally untouched. No external channel is relabelled. */
export async function startGateway({testMode=false,source,port=0}={}) {
 assertTestEnvironment();
 if(testMode!==true || !['mock','p'].includes(source?.mode) || !Number.isInteger(port) || (port!==0 && port!==3210)) throw new Error('EXPLICIT_TEST_MODE_SOURCE_PORT_REQUIRED');
 const auth=connections();
 const invoke=async(token,operation,input)=>{
  const denied=auth.check(token);if(denied) return denied;
  if(futureOperations.includes(operation)) return refusal('WRITE_TOOLS_DISABLED',403);
  if(!readOperations.includes(operation) || !input || typeof input!=='object' || Array.isArray(input) || Object.hasOwn(input,'operation')) return refusal('INVALID_INPUT',400);
  try {parseInput({...input,operation});} catch(e) {return refusal(['INVALID_INPUT','INVALID_ID','INVALID_CURSOR'].includes(e.code)?e.code:'INVALID_INPUT',400);}
  const permission=auth.check(token,operation);if(permission) return permission;
  const result=await source.read({...input,operation});
  return auth.check(token,operation) ?? result;
 };
 const server=createServer(async(req,res)=>{
  const requestId=randomUUID();res.setHeader('x-request-id',requestId);
  const send=(status,result)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(result));};
  try {
   // Reject browser origins and unexpected Host headers; this is a local runner interface.
   if(req.headers.origin || req.headers.host!==`127.0.0.1:${server.address().port}`) return send(403,refusal('FORBIDDEN',403));
   if(req.url==='/healthz' && req.method==='GET') return send(200,{ok:true,mode:source.mode});
   const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization??'')?.[1];
   const denied=auth.check(token);if(denied) return send(denied.error.status,denied);
   if(req.url==='/api/ai/v1/operations' && req.method==='POST') {
    const json=await body(req);
    if(!json || typeof json!=='object' || Array.isArray(json) || Object.keys(json).some(k=>!['operation','input'].includes(k))) return send(400,refusal('INVALID_INPUT',400));
    const result=await invoke(token,json.operation,json.input);
    return send(result.ok?200:result.error.status,result);
   }
   if(req.url==='/mcp' && ['POST','GET'].includes(req.method)) {
    const mcp=new Server({name:'trip-record-local-test',version:'0.1.0'},{capabilities:{tools:{}}});
    mcp.setRequestHandler(ListToolsRequestSchema,async()=>({tools}));
    mcp.setRequestHandler(CallToolRequestSchema,async({params})=>{
     const result=await invoke(token,params.name,params.arguments??{});
     return {content:[{type:'text',text:JSON.stringify(result)}],isError:!result.ok};
    });
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    res.on('close',()=>{void transport.close();void mcp.close();});
    await mcp.connect(transport);
    await transport.handleRequest(req,res,req.method==='POST'?await body(req):undefined);
    return;
   }
   send(404,refusal('NOT_FOUND',404));
  } catch {if(!res.headersSent) send(400,refusal('INVALID_INPUT',400));else res.end();}
 });
 server.requestTimeout=10000;server.headersTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 return {auth,base:`http://127.0.0.1:${server.address().port}`,invoke,
  close:async()=>{await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});},
 };
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 const args=process.argv.slice(2);
 if(args.length!==3 || args[0]!=='--test-mode' || args[1]!=='--source' || !['mock','p'].includes(args[2])) {console.error('需要 --test-mode --source mock|p');process.exitCode=1;}
 else {
  let gateway,source;
  try {
   source=await createSource(args[2]);gateway=await startGateway({testMode:true,source,port:3210});
   console.log(`測試授權 source=${source.mode} ${gateway.base}；Ctrl-C 停止（未綁定連線，預設拒絕）`);
   const stop=async()=>{try {await gateway.close();await source.close();} catch {console.error('測試入口清理失敗；交協調者核對 fixture');process.exitCode=1;}};
   process.once('SIGINT',stop);process.once('SIGTERM',stop);
  } catch {await gateway?.close();await source?.close();console.error('測試入口啟動失敗');process.exitCode=1;}
 }
}
