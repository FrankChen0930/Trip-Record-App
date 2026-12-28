import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { randomBytes } from 'node:crypto';
import { offlineFixture, clientId, appRequest, offlineLookup } from './offline.mjs';
import { consentConnection, revokeConnection } from '../../lib/ai-connect/consent.ts';
import { readOnlyHandler } from '../../lib/ai-connect/handler.ts';
import { connectionResolver, configuredResolver, supabaseUserIssuer } from '../../lib/ai-connect/runtime.ts';
import { serve, readHttp } from './http.mjs';
import { sdkRead } from './sdk.mjs';
import { pgliteClient } from '../ai-ops/pglite.mjs';
test('deployable handler real loopback HTTP: App consent, projection, rename, restart, independent revoke and membership',async()=>{
 const f=await offlineFixture();let server;
 const actor=f.fixture.actors[0];
 const consent=()=>consentConnection(appRequest(actor),clientId,f.fixture.trip,()=>f.appClient(actor));
 try {
  const a=await consent(),b=await consent();
  // Account has two visible trips; consent grants exactly one. Filter precedes limit.
  server=await serve(f.resolver());
  let r=await readHttp(server.url,a.token,{operation:'list_trips',input:{limit:1}});
  assert.deepEqual((await sdkRead(server.url,b.token)).data,r.body.data);
  assert.equal(r.status,200);assert.equal(r.body.data.items.length,1);
  assert.equal(r.body.data.nextCursor,null);assert.equal(r.body.data.items[0].id,f.fixture.trip);
  assert.deepEqual(Object.keys(r.body.data.items[0]).sort(),['id','name','startDate','endDate','timezone','availableOperations'].sort());
  assert.deepEqual(r.body.data.items[0].availableOperations,['list_trips']);assert.equal(r.body.data.items[0].timezone,null);
  assert.match(r.body.requestId,/^[a-f0-9-]{36}$/);
  const code=randomBytes(3).toString('hex');
  await f.db.query('update trips set name=$1 where id=$2',[`合成 ${code}`,f.fixture.trip]);
  assert.equal((await readHttp(server.url,a.token)).body.data.items[0].name,`合成 ${code}`);
  await server.close();server=await serve(f.resolver());
  assert.equal((await readHttp(server.url,a.token)).body.data.items[0].id,f.fixture.trip);
  for(const operation of ['get_itinerary','list_candidates','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']) {
   assert.equal((await readHttp(server.url,a.token,{operation,input:{}})).status,400);
  }
  for(const input of [{actor:'x'},{limit:51},{limit:0},{cursor:'bogus'},{userId:actor.user},{confirmed:true}]) {
   assert.equal((await readHttp(server.url,a.token,{operation:'list_trips',input})).status,400);
  }
  assert.equal((await readHttp(server.url,randomBytes(32).toString('base64url'))).status,403);
  assert.equal((await readHttp(server.url,'')).status,401);
  const badHostStatus=await new Promise((resolve,reject)=>{
   const request=httpRequest(server.url,{method:'POST',headers:{host:'evil.invalid','content-type':'application/json',authorization:`Bearer ${b.token}`}},response=>{response.resume();resolve(response.statusCode);});
   request.on('error',reject);request.end(JSON.stringify({operation:'list_trips',input:{}}));
  });
  assert.equal(badHostStatus,403);
  await revokeConnection(appRequest(actor),a.grantId,()=>f.appClient(actor));
  assert.equal((await readHttp(server.url,a.token)).status,403);
  assert.equal((await readHttp(server.url,b.token)).status,200);
  await f.db.query("update trip_members set status='suspended' where id=$1",[actor.member]);
  assert.equal((await readHttp(server.url,b.token)).status,403);
 } finally {if(server) await server.close();await f.db.close();}
});
test('disabled/configuration/host/body refuse; grant revoked during request never returns data',async()=>{
 const child=fork(new URL('./child.mjs',import.meta.url),[],{execArgv:['--experimental-strip-types'],stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH}});
 const exited=once(child,'exit'),message=once(child,'message');child.send({});
 assert.equal((await message)[0].ready,false);assert.equal((await exited)[0],1);
 assert.throws(()=>configuredResolver({}),/CONFIGURATION_REQUIRED/);
 assert.throws(()=>supabaseUserIssuer(''),/CONFIGURATION_REQUIRED/);
 let calls=0;
 const resolver={async resolve(){calls++;throw new Error('unexpected');}};
 const req=(body='{}',host='allowed.invalid')=>new Request(`http://${host}/api/ai/v1/operations`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${'a'.repeat(43)}`},body});
 const disabled=readOnlyHandler({enabled:false,hosts:['allowed.invalid'],resolver});
 assert.equal((await disabled(req())).status,503);assert.equal(calls,0);
 const active=readOnlyHandler({enabled:true,hosts:['allowed.invalid'],resolver});
 assert.equal((await active(req('{}','evil.invalid'))).status,403);
 assert.equal((await active(req('x'.repeat(4097)))).status,400);assert.equal(calls,0);
 const origin=req();origin.headers.set('origin','https://evil.invalid');assert.equal((await active(origin)).status,403);
 const f=await offlineFixture();
 try {
  const actor=f.fixture.actors[0];
  const a=await consentConnection(appRequest(actor),clientId,f.fixture.trip,()=>f.appClient(actor));
  const lookup=offlineLookup(f.db);let n=0;
  const racing={async lookup(hash){n++;if(n===2) await revokeConnection(appRequest(actor),a.grantId,()=>f.appClient(actor));return lookup.lookup(hash);}};
  const cr=connectionResolver(racing,{async issue(){return 'test';}},()=>pgliteClient(f.db,actor));
  const h=readOnlyHandler({enabled:true,hosts:['allowed.invalid'],resolver:cr});
  const request=req(JSON.stringify({operation:'list_trips',input:{}}));request.headers.set('authorization',`Bearer ${a.token}`);
  const result=await h(request);assert.equal(result.status,403);assert.equal((await result.json()).data,undefined);
 } finally {await f.db.close();}
});
