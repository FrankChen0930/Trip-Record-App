import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';
import { measureAction, type Timing } from '../../tests/local/perf-measurement.ts';
const meta={size:5,sample:'synthetic',run:0,warm:false};
function pageDouble({alert='',status=200}={}) {
 const listeners=new Map<string,(value:unknown)=>void>();
 const req={headers:()=>({'next-action':'synthetic'}),timing:()=>({responseEnd:12})};
 const res={request:()=>req,ok:()=>status<400,status:()=>status,finished:async()=>null};
 const page={on:(name:string,fn:(value:unknown)=>void)=>listeners.set(name,fn),off:(name:string)=>listeners.delete(name),
  getByRole:()=>({filter:()=>({isVisible:async()=>!!alert,textContent:async()=>alert})})} as unknown as Page;
 return {page,listeners,respond:()=>{listeners.get('request')!(req);listeners.get('response')!(res);}};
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
