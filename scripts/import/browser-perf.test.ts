import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page, Request } from '@playwright/test';
import { measureAction, matchesAction, browserPerfPlan, invalidSmallAssertions, type Timing } from '../../tests/local/perf-measurement.ts';
const meta={size:5,sample:'synthetic',run:0,warm:false};
function pageDouble({alert='',status=200}={}) {
 const listeners=new Map<string,(value:unknown)=>void>();
 const req={headers:()=>({'next-action':'synthetic'}),timing:()=>({responseEnd:12})};
 const res={request:()=>req,ok:()=>status<400,status:()=>status,finished:async()=>null};
 const page={on:(name:string,fn:(value:unknown)=>void)=>listeners.set(name,fn),off:(name:string)=>listeners.delete(name),
  getByRole:()=>({filter:()=>({isVisible:async()=>!!alert,textContent:async()=>alert})})} as unknown as Page;
 return {page,listeners,respond:(request:object=req,responseEnd=12)=>{const response={...res,request:()=>request};
  Object.assign(request,{timing:()=>({responseEnd})});
  listeners.get('request')!(request);listeners.get('response')!(response);}};
}
test('browser measurements record application-level SQL timeout at HTTP 200 and allow all six runs to continue',async()=>{
 const rows:Timing[]=[];let saves=0;
 const p=pageDouble({alert:'操作未完成，請檢查內容後重試。輸入已保留。 技術資料 canceling statement due to statement timeout'});
 for(let run=0;run<6;run++) {
  const ok=await measureAction(p.page,{...meta,run,warm:run>0},'preview',async()=>{p.respond();throw new Error('preview not visible');},rows,()=>{saves++;});
  assert.equal(ok,false);assert.equal(p.listeners.size,0);
 }
 assert.equal(saves,6);assert.equal(rows.length,12);
 assert.ok(rows.every(r=>r.outcome==='timeout'&&r.real_pg_ms===null&&r.error_code==='57014'));
});
test('browser measurements continue on reported action failure and HTTP failure without treating assertion regressions as expected',async()=>{
 for(const options of [{alert:'操作未完成，請檢查內容後重試。輸入已保留。'}, {status:500}]) {
  const p=pageDouble(options),rows:Timing[]=[];
  assert.equal(await measureAction(p.page,meta,'confirm',async()=>{p.respond();throw new Error('receipt missing');},rows,()=>{}),false);
  assert.ok(rows.every(r=>r.outcome==='failure'&&r.real_pg_ms===null));
 }
 const p=pageDouble(),rows:Timing[]=[];
 await assert.rejects(measureAction(p.page,meta,'confirm',async()=>{p.respond();throw new Error('wrong receipt count');},rows,()=>{}),/wrong receipt count/);
 assert.equal(p.listeners.size,0);assert.equal(rows.at(-1)?.outcome,'failure');
});
test('successful browser measurement retains click-to-visible and streamed action timing',async()=>{
 const p=pageDouble(),rows:Timing[]=[];
 assert.equal(await measureAction(p.page,meta,'preview',async()=>p.respond(),rows,()=>{}),true);
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.outcome==='success'));
 assert.equal(rows[1].step,'preview_server_action_http');assert.equal(rows[1].real_pg_ms,12);
 assert.equal(p.listeners.size,0);
});

test('browser data assertions commit only one failed row per timing and continue all samples',async()=>{
 const p=pageDouble(),rows:Timing[]=[];let saves=0;
 for(let run=0;run<6;run++) {
  const ok=await measureAction(p.page,{...meta,run,warm:run>0},'confirm',async()=>p.respond(),rows,()=>{saves++;},()=>{
   assert.equal(rows.length,run*2,'timings must stay pending until data assertions pass');
   assert.equal(2,3,'synthetic wrong candidate count');
  });
  assert.equal(ok,false);assert.equal(p.listeners.size,0);
 }
 assert.equal(saves,6);assert.equal(rows.length,12);
 assert.ok(rows.every(r=>r.outcome==='failure'&&r.real_pg_ms===null&&r.error_code==='ASSERTION'));
 for(let run=0;run<6;run++)for(const step of ['confirm_click_to_visible','confirm_server_action_http'])assert.equal(rows.filter(r=>r.run===run&&r.step===step).length,1);
});
test('browser UI assertion failures continue without successful timing rows',async()=>{
 const p=pageDouble(),rows:Timing[]=[];
 assert.equal(await measureAction(p.page,meta,'preview',async()=>{
  p.respond();
  const {expect}=await import('@playwright/test');
  expect(10).toBe(11);
 },rows,()=>{}),false);
 assert.equal(rows.length,2);
 assert.ok(rows.every(r=>r.outcome==='failure'&&r.error_code==='ASSERTION'&&r.real_pg_ms===null));
});
test('browser success waits for async data validation without adding validation time to HTTP timing',async()=>{
 const p=pageDouble(),rows:Timing[]=[];let validated=false;
 assert.equal(await measureAction(p.page,meta,'confirm',async()=>p.respond(),rows,()=>{assert.equal(validated,true);},async()=>{
  assert.equal(rows.length,0);
  await Promise.resolve();validated=true;
 }),true);
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.outcome==='success'));
 assert.equal(rows[1].real_pg_ms,12);
});

function actionRequest(args:unknown[],{method='POST',path='/trip/synthetic/import',header='synthetic',body=JSON.stringify(args)}={}) {
 return {method:()=>method,url:()=>`http://127.0.0.1:3200${path}`,headers:()=>({'next-action':header}),postData:()=>body} as unknown as Request;
}
test('preview timing excludes overlapping history POSTs before and after the matching response',async()=>{
 for(const order of ['before','after']) {
  const p=pageDouble(),rows:Timing[]=[];
  const match=(req:Request)=>matchesAction(req,'synthetic',['合成回覆',false]);
  assert.equal(await measureAction(p.page,meta,'preview',async()=>{
   if(order==='before')p.respond(actionRequest(['synthetic','synthetic-session']),100);
   p.respond(actionRequest(['synthetic','合成回覆',false,'synthetic-session',{requestId:'synthetic'}]),1234);
   if(order==='after')p.respond(actionRequest(['synthetic','synthetic-session']),100);
  },rows,()=>{},undefined,match),true);
  assert.equal(rows.length,2);assert.equal(rows[1].real_pg_ms,1234);
  assert.ok(rows.every(r=>r.outcome==='success'));assert.equal(p.listeners.size,0);
 }
});
test('action matcher requires POST, action header, trip path and exact public arguments',()=>{
 const args=['synthetic','合成回覆',false,'synthetic-session'];
 assert.equal(matchesAction(actionRequest(args),'synthetic',['合成回覆',false]),true);
 for(const req of [actionRequest(['synthetic','合成回覆',true]),actionRequest(['other','合成回覆',false]),actionRequest(['synthetic','synthetic-session']),
  actionRequest(args,{method:'GET'}),actionRequest(args,{header:''}),actionRequest(args,{path:'/trip/other/import'}),actionRequest(args,{body:'unexpected encoding'})]) {
  assert.equal(matchesAction(req,'synthetic',['合成回覆',false]),false);
 }
 assert.equal(matchesAction(actionRequest(['synthetic',['candidate-1','candidate-2','candidate-3'],'hash','synthetic-session']),'synthetic',[['candidate-1','candidate-2','candidate-3']]),true);
});
test('missing or duplicate matching actions record diagnostic assertions instead of plausible timings',async()=>{
 for(const count of [0,2]) {
  const p=pageDouble(),rows:Timing[]=[];
  assert.equal(await measureAction(p.page,meta,'preview',async()=>{
   p.respond(actionRequest(['synthetic','synthetic-session']));
   for(let i=0;i<count;i++)p.respond(actionRequest(['synthetic','合成回覆',false]));
  },rows,()=>{},undefined,req=>matchesAction(req,'synthetic',['合成回覆',false])),false);
  assert.equal(rows.length,2);
  assert.ok(rows.every(r=>r.error_code==='ASSERTION'&&r.error_message.includes('Exactly one matching action')&&r.real_pg_ms===null));
 }
});
test('assertion diagnostics retain the message and redact JWTs in every failed row',async()=>{
 const p=pageDouble(),rows:Timing[]=[];
 await measureAction(p.page,meta,'preview',async()=>{
  p.respond();assert.equal(2,3,'合成資料筆數錯誤 eyJhbGciOiJIUzI1NiJ9.synthetic.signature token=synthetic-secret');
 },rows,()=>{});
 assert.ok(rows.every(r=>r.error_code==='ASSERTION'&&r.error_message.includes('合成資料筆數錯誤')&&r.error_message.includes('[JWT]')&&!r.error_message.includes('eyJ')&&!r.error_message.includes('synthetic-secret')));
});
test('browser diagnostic knobs default to four sizes and six runs and reject invalid plans',()=>{
 assert.deepEqual(browserPerfPlan({}),{sizes:[5,15,50,200],runs:6});
 assert.deepEqual(browserPerfPlan({PERF_SIZES:'5',PERF_RUNS:'1'}),{sizes:[5],runs:1});
 assert.deepEqual(browserPerfPlan({PERF_SIZES:'5, 15',PERF_RUNS:'2'}),{sizes:[5,15],runs:2});
 for(const PERF_SIZES of ['',',','5,5','1','5,NaN','5,'])assert.throws(()=>browserPerfPlan({PERF_SIZES}),/LOCAL_PERF_SIZES/);
 for(const PERF_RUNS of ['','0','-1','1.5','7','NaN'])assert.throws(()=>browserPerfPlan({PERF_RUNS}),/LOCAL_PERF_RUNS/);
});
test('small-size assertions invalidate every label while original large SQL timeouts remain evidence',async()=>{
 const {strictPerfLabel}=await import('../local/perf-results.mjs');
 const base:Timing={...meta,step:'preview_click_to_visible',outcome:'failure',real_pg_ms:null,pglite_ms:null,error_code:'ASSERTION',error_message:'合成斷言'};
 for(const label of ['original','optimized','restored','reapplied']) {
  for(const size of [5,15])assert.equal(invalidSmallAssertions([{...base,size}]).length,1,label);
 }
 const timeout={...base,size:50,outcome:'timeout',error_code:'57014'};
 assert.equal(invalidSmallAssertions([timeout,{...timeout,size:200}]).length,0);
 assert.equal(strictPerfLabel('original'),false);assert.equal(strictPerfLabel('optimized'),true);
});

test('browser visibility timing uses the recorded page frame timestamp rather than assertion completion',async()=>{
 const p=pageDouble(),rows:Timing[]=[];
 let evaluations=0,waits=0;
 Object.assign(p.page,{
  evaluate:async()=>{evaluations++;return evaluations===2?17.25:undefined;},
  waitForFunction:async(_fn:unknown,_arg:unknown,options:{polling:string})=>{assert.equal(options.polling,'raf');waits++;},
 });
 assert.equal(await measureAction(p.page,meta,'preview',async()=>p.respond(),rows,()=>{},undefined,undefined,{kind:'preview',count:11}),true);
 assert.equal(rows[0].step,'preview_click_to_visible');assert.equal(rows[0].real_pg_ms,17.25);
 assert.equal(rows[1].real_pg_ms,12);assert.equal(waits,1);assert.equal(evaluations,3);
 assert.equal(p.listeners.size,0);
});

test('a missing page visibility timestamp is a failed assertion, never a fallback success',async()=>{
 const p=pageDouble(),rows:Timing[]=[];let evaluations=0;
 Object.assign(p.page,{evaluate:async()=>{evaluations++;return null;},waitForFunction:async()=>{}});
 assert.equal(await measureAction(p.page,meta,'confirm',async()=>p.respond(),rows,()=>{},undefined,undefined,{kind:'receipt',count:3}),false);
 assert.ok(rows.every(r=>r.real_pg_ms===null&&r.error_code==='ASSERTION'));
 assert.equal(evaluations,3);assert.equal(p.listeners.size,0);
});

test('measurement exposes the original full assertion before short CSV formatting', async () => {
 const p = pageDouble(), rows: Timing[] = [], captured: unknown[] = [];
 const error = new Error('- Expected - 83\n+ Received + 83\n' + 'synthetic pending difference\n'.repeat(100));
 Object.assign(error, { matcherResult: {} });
 const ok = await measureAction(p.page, meta, 'confirm', async () => { p.respond(); throw error; }, rows, () => {}, undefined, undefined, undefined, e => captured.push(e));
 assert.equal(ok, false); assert.equal(captured[0], error);
 assert.ok((captured[0] as Error).message.length > 300);
 assert.ok(rows.every(r => r.error_message.length <= 300 && r.outcome === 'failure'));
});
