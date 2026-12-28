/** Coordinator ONLY. New disposable p, no 4B.2 write functions; never deploy this driver. */
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createClient } from '@supabase/supabase-js';
import { perfTarget } from '../local/perf-sql.mjs';
import { sql,guard } from '../local/common.mjs';
import { literal as q } from '../local/verify-support.mjs';
import { loadReal,authReady } from '../ai-ops/real.mjs';
import { resumeActor } from '../import/real-fixture.mjs';
import { consentConnection,revokeConnection } from '../../lib/ai-connect/consent.ts';
import { readHttp } from './http.mjs';
import { assertReadOnlyDatabase } from './sql.mjs';
import { sdkRead } from './sdk.mjs';
const pass=s=>console.log(`PASS ${s}`);
async function start(config) {
 const child=fork(new URL('./child.mjs',import.meta.url),[],{execArgv:['--experimental-strip-types'],stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH,NODE_NO_WARNINGS:'1'}});
 const readiness=Promise.race([
  once(child,'message').then(([message])=>{assert.equal(message.ready,true,'HANDLER_NOT_READY');return message.url;}),
  once(child,'exit').then(()=>{throw Error('HANDLER_EXITED');}),
  new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('HANDLER_READY_TIMEOUT')),15000);timer.unref();}),
 ]);
 child.send(config);
 try {return {child,url:await readiness};} catch(error) {child.kill('SIGTERM');throw error;}
}
async function stop(process) {
 if(!process || process.child.exitCode!==null) return;
 const exit=once(process.child,'exit');process.child.send('stop');await exit;
}
async function main() {
 guard();assert.deepEqual(process.argv.slice(2),['--layer','p'],'EXPLICIT_P_REQUIRED');
 const s=perfTarget();assertReadOnlyDatabase(s);await authReady(s);
 const f=loadReal(s),clientId=randomUUID(),code=randomBytes(3).toString('hex');
 const owner=await resumeActor(s,f.actors[0]),other=await resumeActor(s,f.actors[1]);
 const clientFor=actor=>createClient(s.API_URL,s.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${actor.session.access_token}`},fetch:(input,options)=>{
  assert.equal(new URL(input instanceof Request?input.url:String(input)).origin,s.API_URL);
  return fetch(input,{...options,redirect:'error'});
 }}});
 const ownerClient=clientFor(owner),otherClient=clientFor(other);
 const request=actor=>new Request('http://app.invalid/internal',{headers:{authorization:`Bearer ${actor.session.access_token}`}});
 // Supabase verifies both real Auth sessions, separately from external grant tokens.
 assert.equal((await ownerClient.auth.getUser(owner.session.access_token)).data.user.id,owner.user);
 assert.equal((await otherClient.auth.getUser(other.session.access_token)).data.user.id,other.user);pass('合成 App 真 Auth 登入');
 // Wait only for PostgREST schema reload; authenticated statement_timeout remains 8 s.
 const deadline=Date.now()+15000;let ready=false;
 while(Date.now()<deadline) {
  const result=await ownerClient.rpc('ai_connect_revoke',{p_grant:randomUUID()});
  if(!result.error) {ready=true;break;}
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 assert.ok(ready,'POSTGREST_SCHEMA_NOT_READY');
 const oldName=sql(s.DB_URL,`select name from trips where id=${q(f.trip)};`,{readonly:true}).trim();
 const password=randomBytes(32).toString('base64url');let process,roleCreated=false;
 try {
  sql(s.DB_URL,`begin;
   create role ai_connect_probe login inherit nosuperuser nobypassrls nocreatedb nocreaterole password ${q(password)};
   grant ai_connect_broker to ai_connect_probe;
   insert into ai_connect.clients(id,name,enabled) values(${q(clientId)},'合成 SDK 與 HTTP 驗收',true);
   update trips set name=${q(`合成唯讀 ${code}`)} where id=${q(f.trip)};commit;`);roleCreated=true;
  const visible=await ownerClient.rpc('app_trip_summaries').select('id');
  assert.equal(visible.error,null);assert.ok(visible.data.some(t=>t.id===f.secondTrip),'SECOND_TRIP_MUST_BE_VISIBLE_BEFORE_GRANT_FILTER');
  const consent=()=>consentConnection(request(owner),clientId,f.trip,()=>ownerClient);
  const a=await consent(),b=await consent();pass('App 操作同意單旅程，兩條持久連線');
  await assert.rejects(revokeConnection(request(other),a.grantId,()=>otherClient));pass('切換 App 帳號不沿用授權');
  const dbUrl=new URL(s.DB_URL);dbUrl.username='ai_connect_probe';dbUrl.password=password;
  assert.ok(s.JWT_SECRET,'P_JWT_SECRET_REQUIRED');
  const config={AI_CONNECT_BROKER_DATABASE_URL:dbUrl.toString(),AI_CONNECT_SUPABASE_URL:s.API_URL,AI_CONNECT_SUPABASE_ANON_KEY:s.ANON_KEY,AI_CONNECT_SUPABASE_JWT_SECRET:s.JWT_SECRET};
  process=await start(config);
  const first=await readHttp(process.url,a.token,{operation:'list_trips',input:{limit:1}});
  assert.equal(first.status,200);assert.deepEqual(first.body.data.items.map(t=>t.id),[f.trip]);
  assert.equal(first.body.data.nextCursor,null);assert.ok(first.body.data.items[0].name.includes(code));
  assert.equal(first.body.data.items[0].timezone,null);assert.deepEqual(first.body.data.items[0].availableOperations,['list_trips']);pass('獨立 HTTP 讀到短碼，未同意旅程不出現');
  const mcp=await sdkRead(process.url,b.token);assert.deepEqual(mcp.data,first.body.data);pass('本機 SDK 第二連線讀同一授權模型（測試 transport，非供應商登入）');
  sql(s.DB_URL,`update trips set name=${q(`合成唯讀 ${code} 已改名`)} where id=${q(f.trip)};`);
  assert.equal((await readHttp(process.url,a.token)).body.data.items[0].name,`合成唯讀 ${code} 已改名`);pass('App fixture 改名後，同 ID 立即讀到新名稱');
  await stop(process);process=await start(config);
  assert.equal((await readHttp(process.url,a.token)).body.data.items[0].id,f.trip);pass('handler 子程序重啟後 grant 仍有效');
  assert.equal((await readHttp(process.url,randomBytes(32).toString('base64url'))).status,403);
  assert.equal((await readHttp(process.url,other.session.access_token)).status,401);pass('無 grant 或直接帶 App session 均無資料');
  for(const operation of ['get_itinerary','list_candidates','list_drafts','add_candidates','create_plan_draft','undo_action','list_activity']) assert.equal((await readHttp(process.url,a.token,{operation,input:{}})).status,400);
  pass('其他操作全部關閉');
  await revokeConnection(request(owner),a.grantId,()=>ownerClient);
  assert.equal((await readHttp(process.url,a.token)).status,403);assert.equal((await readHttp(process.url,b.token)).status,200);pass('App 單端撤銷立即拒絕，第二端保留');
  sql(s.DB_URL,`update ai_connect.tokens set expires_at=now()-interval '1 second' where grant_id=${q(b.grantId)};`);
  assert.equal((await readHttp(process.url,b.token)).status,403);pass('到期 token 拒絕');
  await revokeConnection(request(owner),b.grantId,()=>ownerClient);
  const c=await consent();
  sql(s.DB_URL,`update trip_members set status='suspended' where id=${q(owner.member)};`);
  assert.equal((await readHttp(process.url,c.token)).status,403);pass('App 成員停權立即拒絕');
 } finally {
  await stop(process);
  if(roleCreated) sql(s.DB_URL,`begin;update trip_members set status='active' where id=${q(owner.member)};update trips set name=${q(oldName)} where id=${q(f.trip)};
   delete from ai_connect.tokens where grant_id in(select id from ai_connect.grants where client_id=${q(clientId)});
   delete from ai_connect.grants where client_id=${q(clientId)};delete from ai_connect.clients where id=${q(clientId)};
   revoke ai_connect_broker from ai_connect_probe;drop role ai_connect_probe;commit;`);
 }
 pass('已關閉本輪子程序並清理本輪 client／probe role，fixture 名稱還原');
}
main().catch(()=>{console.error('FAIL 真 p 唯讀驗收；不輸出憑證或底層錯誤，保留 p 供協調者核對');process.exitCode=1;});
