import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockWorkspacePool } from './workspace.ts';
import type { ImportRequest } from '../domain/import-contract.ts';
const request=(ref:string): ImportRequest=>({schema_version:'1.0',request_id:ref,mode:'direct',target:{type:'trip',id:'demo-trip'},items:[{client_ref:ref,kind:'note',payload:{title:ref},sources:[],depends_on:[]}]});
async function add(entry: ReturnType<MockWorkspacePool['get']>,ref:string) {
 const p=await entry.service.preview(entry.actor,JSON.stringify(request(ref)));
 return entry.service.apply(entry.actor,p,[ref]);
}
test('MOCK absolute server TTL releases workspaces and rejects stale entry writes even with activity',async()=>{
 let now=0;const pool=new MockWorkspacePool({now:()=>now,ttlMs:100,rateRequests:10});
 const first=pool.get('demo-session','demo-trip');await add(first,'a');now=50;
 assert.equal(pool.get('demo-session','demo-trip'),first);now=100;pool.evictExpired();
 assert.equal(pool.size,0);assert.equal(pool.usage().rows,0);
 await assert.rejects(add(first,'stale'),/MOCK.*到期/);
 const next=pool.get('demo-session','demo-trip');assert.notEqual(next,first);assert.equal(next.repository.rows.size,0);
});
test('MOCK per-workspace rate limit resets on fake clock and workspaces count is capped',()=>{
 let now=0;const pool=new MockWorkspacePool({now:()=>now,rateRequests:2,rateWindowMs:20,maxWorkspaces:1});
 pool.get('a','demo-trip');pool.get('a','demo-trip');assert.throws(()=>pool.get('a','demo-trip'),/MOCK.*頻繁/);
 assert.throws(()=>pool.get('b','demo-trip'),/MOCK.*容量/);now=20;pool.get('a','demo-trip');
 assert.equal(pool.size,1);
});
for(const scope of ['global','local'] as const) for(const field of ['rows','places','receipts','changes','bytes'] as const) test(`MOCK ${scope} ${field} cap rejects atomically`,async()=>{
 const pool=new MockWorkspacePool({[scope]:{[field]:field==='bytes'?1000:1},...(scope==='global'?{local:{bytes:1000000}}:{})});
 const a=pool.get('a','demo-trip'),b=scope==='local'?a:pool.get('b','demo-trip');
 if(field==='places') {
  const put=async(entry:typeof a,ref:string)=>{const r=request(ref);r.items[0].kind='place';r.items[0].payload={name_zh:ref};const p=await entry.service.preview(entry.actor,JSON.stringify(r));return entry.service.apply(entry.actor,p,[ref]);};
  await put(a,'a');await assert.rejects(put(b,'b'),/MOCK.*容量/);
 } else if(field==='bytes') await assert.rejects(add(a,'a'.repeat(100)),/MOCK.*容量/);
 else {await add(a,'a');await assert.rejects(add(b,'b'),/MOCK.*容量/);}
 assert.ok(pool.usage()[field] <= (field==='bytes'?1000:1));assert.equal(b.repository.rows.size,scope==='local'&&field!=='bytes'?1:0);
});
test('MOCK previews count and bytes are bounded and returned history is capped',async()=>{
 const pool=new MockWorkspacePool({previewCount:1,local:{history:1}}),entry=pool.get('a','demo-trip');
 const a=await entry.service.preview(entry.actor,JSON.stringify(request('a')));pool.savePreview(entry,a);
 await add(entry,'b');const b=await entry.service.preview(entry.actor,JSON.stringify(request('b')));pool.savePreview(entry,b);
 assert.equal(entry.previews.size,1);assert.equal(entry.previews.has(a.hash),false);
 await add(entry,'c');assert.equal((await entry.service.history(entry.actor,request('c'))).length,1);
 const tiny=new MockWorkspacePool({local:{bytes:100}}),e=tiny.get('a','demo-trip');
 const p=await e.service.preview(e.actor,JSON.stringify(request('large')));assert.throws(()=>tiny.savePreview(e,p),/MOCK.*容量/);assert.equal(e.previews.size,0);
});
