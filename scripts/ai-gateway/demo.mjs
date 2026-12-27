import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { startGateway,createSource } from './server.mjs';
import { httpClient } from './client-http.mjs';
import { mcpClient } from './client-mcp.mjs';
import { readOperations } from '../../lib/ai-ops/contracts.ts';
export async function demo(mode) {
 const source=await createSource(mode);let gateway;const clients=[];
 const line=(client,operation,result,requestId)=>console.log(`來源=${mode==='mock'?'mock 合成共用 repository':'真 p 合成 Auth／caller RLS'} 客戶端=${client} 操作=${operation} 結果=${result} requestId=${requestId}`);
 try {
  gateway=await startGateway({testMode:true,source});
  const health=await fetch(`${gateway.base}/healthz`);assert.deepEqual(await health.json(),{ok:true,mode});
  line('runner','healthz',`就緒 port=${new URL(gateway.base).port}`,health.headers.get('x-request-id'));
  const bind=id=>gateway.auth.bind(id,{operations:[...readOperations]});
  clients.push(httpClient(gateway.base,bind('conn-sites')),await mcpClient(gateway.base,bind('conn-claude')));
  assert.deepEqual((await clients[1].listTools()).tools.map(t=>t.name),[...readOperations]);
  const call=async(index,op,input={},expect=true)=>{
   const {result,requestId}=await clients[index].call(op,input);assert.equal(result.ok,expect,JSON.stringify(result));assert.match(requestId,/^[a-f0-9-]{36}$/);
   const trip=result.ok && op==='list_trips'?result.data.items.find(t=>t.id===source.tripId):null;
   const outcome=result.ok?(trip?`通過 tripId=${trip.id} 名稱=${trip.name}`:'通過'):`拒絕 ${result.error.code}`;
   line(index?'MCP':'Sites HTTP',op,outcome,requestId);return result;
  };
  const both=async(op,input={})=>{const a=await call(0,op,input),b=await call(1,op,input);assert.deepEqual(a,b);return a.data;};
  const trips=await both('list_trips');assert.ok(trips.items.some(t=>t.id===source.tripId && t.name.includes(source.code)));
  await source.rename();line('fixture','改名','完成（非 gateway 工具）','fixture-rename');
  assert.ok((await both('list_trips')).items.find(t=>t.id===source.tripId).name.endsWith('已改名'));
  const tripId=source.tripId;
  await both('get_itinerary',{tripId,day:2});await both('list_candidates',{tripId});await both('get_vote_summary',{tripId});
  const official=await both('get_itinerary',{tripId,day:3});
  const drafts=await both('list_drafts',{tripId});assert.ok(drafts.items.length);
  const draft=drafts.items.find(d=>d.name==='雨天草案');assert.ok(draft);
  const rainy=await both('get_itinerary',{tripId,day:3,draft});assert.equal(rainy.plan.kind,'draft');assert.ok(rainy.timed.length+rainy.timeTbd.length>0);
  line('fixture','Day 3 雨天草案','使用預置草案；未驗 4B.2 寫入','fixture-preset');
  assert.deepEqual(await both('get_itinerary',{tripId,day:3}),official);
  gateway.auth.revoke('conn-sites');await call(0,'list_trips',{},false);await call(1,'list_trips');
  clients[0]=httpClient(gateway.base,bind('conn-sites'));await call(0,'list_trips');
  await source.removeAccess();line('fixture','移除旅程資格','完成（非 gateway 工具）','fixture-revoke');
  for(const i of [0,1]) {const result=await call(i,'get_itinerary',{tripId,day:2},false);assert.ok(['FORBIDDEN','NOT_FOUND'].includes(result.error.code));}
 } finally {
  await Promise.allSettled(clients.map(c=>c.close()));
  const port=gateway && Number(new URL(gateway.base).port);await gateway?.close();await source.close();
  if(port) {const probe=createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(port,'127.0.0.1',resolve);});await new Promise(resolve=>probe.close(resolve));line('runner','停止','埠已釋放','runner-cleanup');}
 }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 const args=process.argv.slice(2);
 if(args.length!==2 || args[0]!=='--source' || !['mock','p'].includes(args[1])) {console.error('需要 --source mock|p');process.exitCode=1;}
 else try {await demo(args[1]);} catch {console.error('示範失敗；未宣告通過');process.exitCode=1;}
}
