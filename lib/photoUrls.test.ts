import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoUrlsResponse, MEDIA_TTL_SECONDS } from './photoUrls.ts';
import { AccessError, requireMember } from './serverAuth.ts';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const key = `trips/${id(40)}/day1/test.jpg`;
const request = (body: unknown, headers = {}) => new Request('https://app.test/api/photos/urls', {
  method: 'POST', headers: { host: 'app.test', origin: 'https://app.test', authorization: 'Bearer synthetic', ...headers }, body: JSON.stringify(body),
});
const body = { tripId: id(40), photoIds: [id(1), id(2), id(3), id(4)], variant: 'thumb', key: 'client/key.jpg' };
function setup(rows = [{ id:id(1), trip_id:id(40), is_storage:true, storage_path:key }]) {
  const calls: unknown[] = [];
  const q = { select: (v: string) => { calls.push(v); return q; }, eq: (k: string,v: string) => { calls.push([k,v]); return q; }, in: async (k: string,v: string[]) => { calls.push([k,v]); return {data:rows,error:null}; } };
  return { calls, deps: { authorize: async () => ({client:{from:(table: string)=>{calls.push(table);return q;}} as never,memberId:id(2),admin:false}),
    trip: async () => {}, now: () => 1000, sign: async (key: string,ttl: number) => { calls.push({key,ttl}); return 'https://signed.test/object?token=synthetic'; } } };
}
test('media route signs only RLS-visible rows; ignores client keys; validates prefix and uses thumbnail + TTL + no-store', async()=>{
  const {calls,deps}=setup([
    {id:id(1),trip_id:id(40),is_storage:true,storage_path:key},
    {id:id(3),trip_id:id(40),is_storage:true,storage_path:`trips/${id(41)}/day1/hidden.jpg`},
    {id:id(4),trip_id:id(40),is_storage:true,storage_path:`trips/${id(40)}-suffix/day1/bad.jpg`},
  ]);
  const response=await photoUrlsResponse(request(body),deps);
  assert.equal(response.status,200); assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(Object.keys(await response.clone().json()),[id(1)]);
  assert.deepEqual(calls.filter(c=>typeof c==='object' && c && 'ttl' in c),[{key:key.replace('.jpg','_thumb.webp'),ttl:900}]);
  assert.equal((await response.json())[id(1)].expiresAt,1000+MEDIA_TTL_SECONDS*1000);
  assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(['trip_id',id(40)])));
});
test('originals and video thumb requests sign original, never invent a video thumbnail',async()=>{
  for(const [variant,path] of [['original',key],['thumb',key.replace('.jpg','.mp4')]]) {
    const {calls,deps}=setup([{id:id(1),trip_id:id(40),is_storage:true,storage_path:path}]);
    await photoUrlsResponse(request({...body,variant}),deps);
    assert.deepEqual(calls.at(-1),{key:path,ttl:900});
  }
});
test('media route rejects >100 IDs, bad variants/IDs and returns no-store on all errors',async()=>{
  for(const invalid of [{...body,photoIds:Array(101).fill(id(1))},{...body,variant:'key'},{...body,photoIds:['bad']},null]) {
    const response=await photoUrlsResponse(request(invalid),setup().deps);
    assert.equal(response.status,400); assert.equal(response.headers.get('Cache-Control'),'no-store');
  }
});
test('media route 401/403, verified-token auth, unavailable RLS and signing errors fail closed without leaking details',async()=>{
  const deps=setup().deps;
  const missing=await photoUrlsResponse(request(body,{authorization:''}),{...deps,authorize:req=>requireMember(req)});
  assert.equal(missing.status,401);
  for(const status of [401,403,503]) {
    const response=await photoUrlsResponse(request(body),{...deps,authorize:async()=>{throw new AccessError('DENIED',status);}});
    assert.equal(response.status,status);assert.equal(response.headers.get('Cache-Control'),'no-store');
  }
  const forbidden=await photoUrlsResponse(request(body),{...deps,trip:async()=>{throw new AccessError('TRIP_FORBIDDEN',403);}});
  assert.equal(forbidden.status,403);
  const response=await photoUrlsResponse(request(body),{...deps,sign:async()=>{throw new Error('secret/key/url');}});
  assert.equal(response.status,500);assert.deepEqual(await response.json(),{error:'REQUEST_FAILED'});
  const origin=await photoUrlsResponse(request(body,{origin:'https://evil.test'}),deps);
  assert.equal(origin.status,403);assert.equal(origin.headers.get('Cache-Control'),'no-store');
});
test('RLS query failure cannot fall back to signing; empty and exactly 100-ID requests are valid',async()=>{
  const {deps}=setup();
  const broken={...deps,authorize:async()=>({client:{from:()=>({select:()=>({eq:()=>({in:async()=>({data:null,error:{message:'private query details'}})})})})} as never,memberId:id(2),admin:false})};
  const response=await photoUrlsResponse(request(body),broken);
  assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'AUTHORIZATION_UNAVAILABLE'});
  assert.equal((await photoUrlsResponse(request({...body,photoIds:[]}),deps)).status,200);
  assert.equal((await photoUrlsResponse(request({...body,photoIds:Array.from({length:100},(_,i)=>id(i+1))}),deps)).status,200);
});
