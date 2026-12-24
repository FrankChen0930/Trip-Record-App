import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchGoogleListUrl } from './googleList.ts';
test('Google list proxy rejects protocol, credentials, port and spoofed hosts before any fetch',async()=>{
 for(const url of ['http://google.com/maps','https://google.com:8443/maps','https://user:password@google.com/maps','https://google.com.example.test/maps','https://127.0.0.1/maps','file://google.com/maps'])
  await assert.rejects(fetchGoogleListUrl(url,async()=>{throw new Error('must not fetch');}),/INVALID_GOOGLE_LIST_URL/);
});
test('each redirect is revalidated, permitted short link works with manual bounded fetch',async()=>{
 const requests: string[]=[];
 const fake: typeof fetch=async(input,init)=>{
  requests.push(String(input)); assert.equal(init?.redirect,'manual'); assert.ok(init?.signal);
  return requests.length===1?new Response(null,{status:302,headers:{location:'https://www.google.com/maps/placelists/list/SYNTHETIC_LIST_123456'}}):new Response('synthetic response');
 };
 const result=await fetchGoogleListUrl('https://maps.app.goo.gl/synthetic',fake);
 assert.equal(requests.length,2);assert.ok(result.url.endsWith('SYNTHETIC_LIST_123456'));assert.equal(await result.response.text(),'synthetic response');
 let count=0;
 await assert.rejects(fetchGoogleListUrl('https://google.com/url',async()=>{count++;return new Response(null,{status:302,headers:{location:'http://127.0.0.1/private'}});}),/INVALID_GOOGLE_LIST_URL/);
 assert.equal(count,1);
});
test('redirect loops and missing Location fail closed',async()=>{
 let count=0;
 await assert.rejects(fetchGoogleListUrl('https://google.com/maps',async()=>{count++;return new Response(null,{status:302,headers:{location:'/maps'}});}),/REDIRECT_LIMIT/);
 assert.equal(count,6);
 await assert.rejects(fetchGoogleListUrl('https://google.com/maps',async()=>new Response(null,{status:302})),/REDIRECT_LIMIT/);
});
