import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MediaCache } from './mediaCache.ts';

test('media hook cache batches unique visible IDs in groups <=100; caches until 1 minute before expiry',async()=>{
  let now=1000;
  const batches:string[][]=[];
  const cache=new MediaCache(async ids=>{batches.push(ids);return Object.fromEntries(ids.map(id=>[id,{url:`signed:${id}`,expiresAt:now+900000}]));},()=>now);
  const ids=Array.from({length:205},(_,i)=>String(i));
  assert.equal(Object.keys(await cache.load([...ids,ids[0]])).length,205);
  assert.deepEqual(batches.map(b=>b.length),[100,100,5]);
  now+=839999;await cache.load(ids);assert.equal(batches.length,3);
  now+=1;await cache.load(ids);assert.equal(batches.length,6);
});
test('media hook refresh on image/video error retries once, hides missing IDs and propagates failures',async()=>{
  let calls=0;
  const cache=new MediaCache(async ids=>{calls++;return Object.fromEntries(ids.filter(id=>id!=='hidden').map(id=>[id,{url:`signed:${calls}`,expiresAt:900000}]));},()=>0);
  assert.deepEqual(Object.keys(await cache.load(['visible','hidden'])),['visible']);
  assert.equal((await cache.refreshOnce('visible')).visible.url,'signed:2');
  await assert.rejects(cache.refreshOnce('visible'),/MEDIA_LOAD_FAILED/);
  assert.equal(calls,2);
  const failed=new MediaCache(async()=>{throw new Error('denied');});
  await assert.rejects(failed.load(['a']),/denied/);await assert.rejects(failed.refreshOnce('a'),/denied/);
  await assert.rejects(failed.refreshOnce('a'),/MEDIA_LOAD_FAILED/);
});
test('media hook concurrent identical loads share one request; a new cache does not inherit another session',async()=>{
  let calls=0;
  const cache=new MediaCache(async ids=>{calls++;return Object.fromEntries(ids.map(id=>[id,{url:'signed',expiresAt:900000}]));},()=>0);
  await Promise.all([cache.load(['a']),cache.load(['a'])]);assert.equal(calls,1);
  const other=new MediaCache(async()=>({}),()=>0);assert.deepEqual(await other.load(['a']),{});
});

test('identity reset clears cached URLs and discards in-flight results and refresh retries', async () => {
  const { resetSessionState } = await import('../../auth/sessionBoundary.ts');
  let finish!: (value: Record<string, { url: string; expiresAt: number }>) => void;
  let calls = 0;
  const cache = new MediaCache(async () => {
    calls++;
    return new Promise(resolve => { finish = resolve; });
  }, () => 0);
  const pending = cache.load(['a']);
  resetSessionState();
  finish({ a: { url: 'signed:user-a', expiresAt: 900000 } });
  assert.deepEqual(await pending, {});
  assert.deepEqual(await cache.load(['a']), {});
  assert.deepEqual(await cache.refreshOnce('a'), {});
  assert.equal(calls, 1);
  const b = new MediaCache(async () => ({ a: { url: 'signed:user-b', expiresAt: 900000 } }), () => 0);
  assert.equal((await b.load(['a'])).a.url, 'signed:user-b');
  resetSessionState();
  assert.deepEqual(await b.load(['a']), {});
});
